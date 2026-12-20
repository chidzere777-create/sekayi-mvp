// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WorkersApp from "../src/modules/workers/WorkersApp.jsx";
import { workersApi } from "../src/modules/workers/workersApi.js";

const providerId = "18468a40-72a6-431f-aadb-ea562a2a8161";
const baseProvider = {
  id: providerId,
  identity: { name: "William R", image: null },
  providerType: "Individual professional",
  providerTypeCode: "individual",
  introduction: "Plumber",
  generalLocation: "Harare",
  primaryLocation: "Harare",
  serviceAreas: ["Harare"],
  verificationStatus: "registered",
};
const account = { publicId: "account-william" };
const providerWorkspace = {
  id: providerId,
  providerTypeCode: "individual",
  identity: { name: "William R" },
  introduction: "Plumber",
  availability: "",
  generalLocationId: 1,
  generalLocationSlug: "harare",
  privatePhone: "",
  privateEmail: "",
  publicPhone: "",
  publicWhatsApp: "",
  publicContactOptIn: false,
  status: "published",
  skills: [],
  serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
};

function mockWorkers({ onListProviders, getProvider }) {
  vi.spyOn(workersApi, "getConfig").mockResolvedValue({ transactionsEnabled: false });
  vi.spyOn(workersApi, "listLocations").mockResolvedValue([]);
  vi.spyOn(workersApi, "getAccountMe").mockResolvedValue({ account });
  vi.spyOn(workersApi, "listNotifications").mockResolvedValue([]);
  vi.spyOn(workersApi, "listProviders").mockImplementation(onListProviders);
  vi.spyOn(workersApi, "getProvider").mockImplementation(getProvider);
  vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(providerWorkspace);
  vi.spyOn(workersApi, "replaceMyServiceAreas").mockResolvedValue({
    serviceAreas: [],
    serviceAreaDetails: [],
  });
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
});

describe("public provider data freshness", () => {
  it("refreshes directory results after a skills save and when returning to Discover", async () => {
    const user = userEvent.setup();
    let directorySkills = [];
    const listProviders = vi.fn(async () => ({
      items: [{ ...baseProvider, skills: directorySkills }],
      total: 1,
    }));
    const getProvider = vi.fn(async () => ({
      ...baseProvider,
      skills: directorySkills,
    }));
    mockWorkers({ onListProviders: listProviders, getProvider });
    vi.spyOn(workersApi, "replaceMySkills").mockImplementation(async (skills) => {
      directorySkills = skills.map((skill) => ({
        categoryId: skill.categorySlug,
        categoryName: "Plumbing & Water Systems",
        subcategory: null,
        serviceName: skill.skillName,
        experienceYears: skill.experienceYears,
      }));
      return { skills: directorySkills };
    });

    render(<WorkersApp />);
    await screen.findByTestId(`provider-card-${providerId}`);
    let callsBeforeSave = listProviders.mock.calls.length;

    await user.click(screen.getByTestId("tab-workers-provider"));
    await waitFor(() => {
      expect(screen.getByLabelText(/Public display name/i).value).toBe("William R");
    });
    await user.selectOptions(
      screen.getByLabelText("Skill category"),
      "plumbing-water-systems",
    );
    await user.type(
      screen.getByPlaceholderText("Specific skill (e.g. Solar installation)"),
      "Pipe repairs",
    );
    await user.click(screen.getByRole("button", { name: "Add skill" }));
    await user.click(screen.getByRole("button", { name: "Save skills" }));
    await screen.findByTestId("provider-save-feedback-skills");
    await waitFor(() => expect(listProviders.mock.calls.length).toBeGreaterThan(callsBeforeSave));

    callsBeforeSave = listProviders.mock.calls.length;
    await user.click(screen.getByTestId("tab-workers-discover"));
    await waitFor(() => expect(listProviders.mock.calls.length).toBeGreaterThan(callsBeforeSave));
    expect(await screen.findByText("Pipe repairs")).toBeTruthy();
  });

  it("loads current profile details instead of rendering the selected card object", async () => {
    const user = userEvent.setup();
    const currentSkill = {
      categoryId: "plumbing-water-systems",
      categoryName: "Plumbing & Water Systems",
      subcategory: null,
      serviceName: "Current profile skill",
      experienceYears: null,
    };
    const getProvider = vi.fn().mockResolvedValue({
      ...baseProvider,
      skills: [currentSkill],
    });
    mockWorkers({
      onListProviders: async () => ({
        items: [{ ...baseProvider, skills: [] }],
        total: 1,
      }),
      getProvider,
    });

    render(<WorkersApp />);
    await screen.findByTestId(`provider-card-${providerId}`);
    await user.click(screen.getByTestId(`button-view-provider-profile-${providerId}`));

    expect(await screen.findByText("Current profile skill")).toBeTruthy();
    expect(getProvider).toHaveBeenCalledWith(providerId);
    expect(screen.queryByText("Skills and services not supplied.")).toBeNull();
  });
});
