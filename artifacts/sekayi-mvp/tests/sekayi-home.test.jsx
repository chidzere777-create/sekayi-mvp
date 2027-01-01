// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SekayiWelcomeHome from "../src/SekayiWelcomeHome.jsx";
import ServiceSwitcher from "../src/components/ServiceSwitcher.jsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Sekayi super-app entry", () => {
  it("shows the original brand mark and illustrated direct service destinations", () => {
    render(<SekayiWelcomeHome />);

    expect(screen.getByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sekayi" }).getAttribute("src")).toContain("sekayi-logo.png");
    expect(screen.getByTestId("service-card-market").getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-card-workers").getAttribute("href")).toBe("/workers");
    expect(screen.getByTestId("service-card-jobs").getAttribute("href")).toBe("/jobs");
    expect(screen.getByTestId("service-card-market").querySelector("img").getAttribute("src")).toContain("sekayi-market-card.png");
    expect(screen.getByTestId("service-card-workers").querySelector("img").getAttribute("src")).toContain("sekayi-workers-card.png");
    expect(screen.getByTestId("service-card-jobs").querySelector("img").getAttribute("src")).toContain("sekayi-jobs-card.png");
  });

  it.each([
    ["Market", "market"],
    ["Workers", "workers"],
    ["Jobs", "jobs"],
  ])("emphasizes %s and dims the other cards before navigation", (name, tone) => {
    vi.useFakeTimers();
    render(<SekayiWelcomeHome />);

    fireEvent.click(screen.getByTestId(`service-card-${tone}`));

    const selected = screen.getByTestId(`service-card-${tone}`);
    expect(selected.classList.contains("is-selected")).toBe(true);
    expect(selected.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe(`Opening ${name}`);

    for (const otherTone of ["market", "workers", "jobs"].filter((value) => value !== tone)) {
      expect(screen.getByTestId(`service-card-${otherTone}`).classList.contains("is-dimmed")).toBe(true);
    }
  });

  it("opens and closes exactly three accessible service destinations", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<ServiceSwitcher active="jobs" />);

    const open = screen.getByRole("button", { name: "Open services" });
    expect(open.textContent.trim()).toBe("");
    expect(open.getAttribute("title")).toBe("Open services");
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("navigation", { name: "Choose a Sekayi service" })).toBeNull();

    fireEvent.click(open);
    const close = screen.getByRole("button", { name: "Close services" });
    expect(close.textContent.trim()).toBe("");
    expect(close.getAttribute("title")).toBe("Close services");
    expect(close.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByRole("navigation", { name: "Choose a Sekayi service" });
    expect(menu.querySelectorAll("a")).toHaveLength(3);
    expect(screen.getByTestId("service-switcher-market").getAttribute("aria-current")).toBeNull();
    expect(screen.getByTestId("service-switcher-market").getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-switcher-workers").getAttribute("href")).toBe("/workers");
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("href")).toBe("/jobs");
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("aria-current")).toBe("page");
    expect(fetch).not.toHaveBeenCalled();

    fireEvent.click(close);
    expect(screen.getByRole("button", { name: "Open services" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("navigation", { name: "Choose a Sekayi service" })).toBeNull();
  });
});
