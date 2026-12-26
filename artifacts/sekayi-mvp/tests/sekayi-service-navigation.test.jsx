// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SekayiAppShell from "../src/SekayiAppShell.jsx";

vi.mock("../src/App.jsx", () => ({ default: () => <div>Market test surface</div> }));
vi.mock("../src/AdminAuthApp.jsx", () => ({ default: () => <div>Admin test surface</div> }));
vi.mock("../src/modules/workers/WorkersApp.jsx", () => ({ default: () => <div>Workers test surface</div> }));
vi.mock("../src/modules/jobs/SekayiJobsApp.jsx", () => ({ default: () => <div>Jobs chunk loaded</div> }));
vi.mock("../src/modules/home/SekayiHome.jsx", () => ({
  default: () => <div>Sekayi homepage test surface</div>,
  SekayiRouteNotice: () => <div>Route notice</div>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function availableResponse(enabled) {
  return { ok: true, json: async () => ({ jobsEnabled: enabled }) };
}

describe("Sekayi universal service navigation", () => {
  it.each(["market", "workers", "jobs"])("renders common home and service controls in %s", async (activeSurface) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(availableResponse(true)));
    render(<SekayiAppShell activeSurface={activeSurface} />);

    expect(screen.getByRole("link", { name: "Sekayi home" }).getAttribute("href")).toBe("/");
    expect(await screen.findByRole("button", { name: "Choose Sekayi service" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose Sekayi service" }));
    expect(await screen.findByRole("menu", { name: "Sekayi services" })).toBeTruthy();
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    expect(screen.getByRole("menuitem", { name: /SekayiMarket/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /SekayiWorkers/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /SekayiJobs/ })).toBeTruthy();
  });

  it("navigates to the selected service and closes the menu", async () => {
    const navigate = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(availableResponse(true)));
    render(<SekayiAppShell activeSurface="market" navigate={navigate} />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose Sekayi service" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /SekayiWorkers/ }));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/workers");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes without reloading when the user selects the current service", async () => {
    const navigate = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(availableResponse(true)));
    render(<SekayiAppShell activeSurface="market" navigate={navigate} />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose Sekayi service" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /SekayiMarket/ }));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("omits Jobs from navigation and keeps the Jobs route unavailable when disabled", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(availableResponse(false)));
    render(<SekayiAppShell activeSurface="jobs" />);

    expect(await screen.findByRole("heading", { name: "SekayiJobs is unavailable" })).toBeTruthy();
    expect(screen.getByTestId("sekayi-home-control").getAttribute("href")).toBe("/");
    expect(screen.getByRole("main").querySelector("a").getAttribute("href")).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: "Choose Sekayi service" }));
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.queryByRole("menuitem", { name: /SekayiJobs/ })).toBeNull();
    expect(screen.queryByText("Jobs chunk loaded")).toBeNull();
  });

  it("fails closed on feature API errors and retries before loading Jobs", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("private network detail"))
      .mockResolvedValueOnce(availableResponse(true));
    vi.stubGlobal("fetch", fetchMock);
    render(<SekayiAppShell activeSurface="jobs" />);

    expect(await screen.findByText(/couldn't confirm that SekayiJobs is available/i)).toBeTruthy();
    expect(screen.queryByText("Jobs chunk loaded")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry availability check" }));
    expect(await screen.findByText("Jobs chunk loaded")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps Jobs unavailable while the feature response is loading", async () => {
    let resolveResponse;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { resolveResponse = resolve; })));
    render(<SekayiAppShell activeSurface="jobs" />);
    expect(screen.getByRole("status").textContent).toContain("Checking SekayiJobs availability");
    expect(screen.queryByText("Jobs chunk loaded")).toBeNull();

    resolveResponse(availableResponse(false));
    await waitFor(() => expect(screen.getByRole("heading", { name: "SekayiJobs is unavailable" })).toBeTruthy());
  });

  it("supports menu arrow keys, Escape focus return, and outside click", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(availableResponse(true)));
    render(<SekayiAppShell activeSurface="workers" />);
    const trigger = await screen.findByRole("button", { name: "Choose Sekayi service" });
    fireEvent.click(trigger);

    const market = screen.getByRole("menuitem", { name: /SekayiMarket/ });
    const workers = screen.getByRole("menuitem", { name: /SekayiWorkers/ });
    await waitFor(() => expect(document.activeElement).toBe(market));
    fireEvent.keyDown(market, { key: "ArrowDown" });
    expect(document.activeElement).toBe(workers);
    fireEvent.keyDown(workers, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(await screen.findByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
