// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import SekayiWelcomeHome from "../src/SekayiWelcomeHome.jsx";
import ServiceSwitcher from "../src/components/ServiceSwitcher.jsx";

afterEach(cleanup);

describe("Sekayi super-app entry", () => {
  it("shows the original brand mark and direct service destinations", () => {
    render(<SekayiWelcomeHome />);

    expect(screen.getByRole("heading", { name: "Welcome" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sekayi" }).getAttribute("src")).toContain("sekayi-logo.png");
    expect(screen.getByTestId("service-card-market").getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-card-workers").getAttribute("href")).toBe("/workers");
    expect(screen.getByTestId("service-card-jobs").getAttribute("href")).toBe("/jobs");
  });

  it("exposes accessible destinations and marks the current service", () => {
    render(<ServiceSwitcher active="jobs" />);

    expect(screen.getByRole("navigation", { name: "Sekayi destinations" })).toBeTruthy();
    expect(screen.getByTestId("service-switcher-home").getAttribute("href")).toBe("/");
    expect(screen.getByTestId("service-switcher-market").getAttribute("aria-current")).toBeNull();
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("aria-current")).toBe("page");
  });
});
