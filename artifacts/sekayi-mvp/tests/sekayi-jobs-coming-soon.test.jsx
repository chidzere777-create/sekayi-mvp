// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import SekayiJobsComingSoon from "../src/SekayiJobsComingSoon.jsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SekayiJobs Coming Soon surface", () => {
  it("renders the service notice without issuing API requests", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    render(<SekayiJobsComingSoon />);

    expect(screen.getByRole("heading", { name: "SekayiJobs" })).toBeTruthy();
    expect(screen.getByText("Coming soon")).toBeTruthy();
    fireEvent.click(screen.getByTestId("services-toggle-jobs-floating"));
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("aria-current")).toBe("page");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("provides an embedded notice for the Workers Jobs tab", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    render(<SekayiJobsComingSoon embedded />);

    expect(screen.getByTestId("sekayi-jobs-coming-soon")).toBeTruthy();
    expect(screen.queryByTestId("service-switcher-jobs")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
