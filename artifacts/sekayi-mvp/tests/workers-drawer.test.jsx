// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render as renderWithTestingLibrary, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "../src/queryClient.js";
import WorkersApp from "../src/modules/workers/WorkersApp.jsx";
import { workersApi } from "../src/modules/workers/workersApi.js";

function render(ui, options) {
  return renderWithTestingLibrary(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
    options,
  );
}

function mockWorkersSession({ account = null, transactionsEnabled = false } = {}) {
  vi.spyOn(workersApi, "getConfig").mockResolvedValue({ transactionsEnabled });
  vi.spyOn(workersApi, "listLocations").mockResolvedValue([]);
  vi.spyOn(workersApi, "getAccountMe").mockResolvedValue({ account });
  vi.spyOn(workersApi, "listNotifications").mockResolvedValue([]);
  vi.spyOn(workersApi, "listProviders").mockResolvedValue({ items: [] });
  vi.spyOn(workersApi, "listMyServiceRequests").mockResolvedValue([]);
  vi.spyOn(workersApi, "listMyBookings").mockResolvedValue([]);
  vi.spyOn(workersApi, "listMyDisputes").mockResolvedValue({ disputes: [] });
}

beforeEach(() => {
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false } });
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  queryClient.setDefaultOptions({});
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
});

describe("SekayiWorkers side drawer", () => {
  it("opens Jobs with the shared application QueryClient and highlights the active destination", async () => {
    mockWorkersSession();
    const user = userEvent.setup();
    render(<WorkersApp />);

    await user.click(screen.getByTestId("button-open-workers-drawer"));
    expect(screen.getByTestId("workers-destination-discover").getAttribute("aria-current")).toBe("page");
    await user.click(screen.getByTestId("workers-destination-jobs"));

    expect(screen.getByRole("heading", { name: /A better route/ })).toBeTruthy();
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    expect(screen.getByTestId("workers-destination-jobs").getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("workers-destination-provider").getAttribute("aria-current")).toBeNull();
  });

  it("toggles Night Mode, preserves shared theme storage through a tab change and remount", async () => {
    mockWorkersSession();
    const user = userEvent.setup();
    const first = render(<WorkersApp />);
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    await user.click(screen.getByTestId("workers-destination-theme"));
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(localStorage.getItem("sekayiTheme")).toBe("dark");
    });
    await user.click(screen.getByTestId("workers-destination-jobs"));
    expect(screen.getByRole("heading", { name: /A better route/ })).toBeTruthy();
    first.unmount();

    mockWorkersSession();
    render(<WorkersApp />);
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
    expect(localStorage.getItem("sekayiTheme")).toBe("dark");
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    expect(screen.getByTestId("workers-destination-theme").textContent).toContain("Night Mode");
    expect(screen.getByTestId("workers-destination-theme").getAttribute("aria-pressed")).toBe("true");
  });

  it("closes from the close button, backdrop and Escape", async () => {
    mockWorkersSession();
    const user = userEvent.setup();
    render(<WorkersApp />);
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    await user.click(screen.getByTestId("button-close-workers-drawer"));
    await waitFor(() => expect(screen.queryByTestId("workers-drawer")).toBeNull());

    await user.click(screen.getByTestId("button-open-workers-drawer"));
    await user.click(screen.getByTestId("workers-drawer-backdrop"));
    await waitFor(() => expect(screen.queryByTestId("workers-drawer")).toBeNull());

    await user.click(screen.getByTestId("button-open-workers-drawer"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("workers-drawer")).toBeNull());
  });

  it("only exposes requests and bookings when signed in and transactions are enabled; notifications need only sign-in", async () => {
    mockWorkersSession();
    const user = userEvent.setup();
    const guest = render(<WorkersApp />);
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    expect(screen.queryByTestId("workers-destination-requests")).toBeNull();
    expect(screen.queryByTestId("workers-destination-bookings")).toBeNull();
    expect(screen.queryByTestId("workers-destination-notifications")).toBeNull();
    expect(screen.getByTestId("workers-destination-provider")).toBeTruthy();
    guest.unmount();

    mockWorkersSession({ account: { publicId: "acct-drawer" }, transactionsEnabled: false });
    render(<WorkersApp />);
    await waitFor(() => expect(workersApi.getAccountMe).toHaveBeenCalled());
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    expect(screen.queryByTestId("workers-destination-requests")).toBeNull();
    expect(screen.queryByTestId("workers-destination-bookings")).toBeNull();
    expect(screen.getByTestId("workers-destination-notifications")).toBeTruthy();
    await user.click(screen.getByTestId("workers-destination-notifications"));
    expect(await screen.findByTestId("workers-notifications-section")).toBeTruthy();
    expect(screen.getByTestId("workers-destination-notifications")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Service requests/ })).toBeNull();

    cleanup();
    vi.restoreAllMocks();
    mockWorkersSession({ account: { publicId: "acct-transactions" }, transactionsEnabled: true });
    render(<WorkersApp />);
    await waitFor(() => expect(workersApi.getAccountMe).toHaveBeenCalled());
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    expect(screen.getByTestId("workers-destination-requests")).toBeTruthy();
    expect(screen.getByTestId("workers-destination-bookings")).toBeTruthy();
    expect(screen.getByTestId("workers-destination-notifications")).toBeTruthy();

    await user.click(screen.getByTestId("workers-destination-requests"));
    expect(screen.getByTestId("workers-destination-requests").getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: /Service requests/ })).toBeTruthy();
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    await user.click(screen.getByTestId("workers-destination-bookings"));
    expect(screen.getByTestId("workers-destination-bookings").getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: /My bookings/ })).toBeTruthy();
  });

  it("uses the Market support contact target without adding admin destinations", async () => {
    mockWorkersSession();
    const user = userEvent.setup();
    render(<WorkersApp />);
    await user.click(screen.getByTestId("button-open-workers-drawer"));
    const support = screen.getByTestId("link-workers-support");
    expect(support.getAttribute("href")).toBe("https://wa.me/263779701742");
    expect(screen.queryByText(/administrator|admin review/i)).toBeNull();
  });
});
