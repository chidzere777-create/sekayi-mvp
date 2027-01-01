// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render as renderWithTestingLibrary, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import WorkersApp from "../src/modules/workers/WorkersApp.jsx";
import { SERVICE_CATEGORIES } from "../src/modules/workers/serviceCategories.js";
import ProviderCard from "../src/modules/workers/ProviderCard.jsx";
import ProviderProfile from "../src/modules/workers/ProviderProfile.jsx";
import ProviderDashboard from "../src/modules/workers/ProviderDashboard.jsx";
import CustomerDashboard from "../src/modules/workers/CustomerDashboard.jsx";
import { workersApi } from "../src/modules/workers/workersApi.js";
import {
  PROFILE_PREVIEW,
  providerMatches,
} from "../src/modules/workers/providerData.js";

function render(ui, options) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderWithTestingLibrary(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
    options,
  );
}

const TEST_PROVIDER_CATEGORIES = SERVICE_CATEGORIES.map((category, index) => ({
  ...category,
  numericId: index + 1,
  subcategories:
    category.id === SERVICE_CATEGORIES[2].id
      ? [
          { id: 42, slug: "water-tanks", name: "Water tanks" },
          { id: 43, slug: "water-heaters", name: "Water heaters" },
        ]
      : [],
}));

beforeEach(() => {
  window.history.replaceState({}, "", "/workers");
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  vi.spyOn(workersApi, "listProviders").mockResolvedValue({
    items: [],
    total: 0,
  });
  vi.spyOn(workersApi, "listCategories").mockResolvedValue(
    TEST_PROVIDER_CATEGORIES,
  );
  vi.spyOn(workersApi, "checkAdminAccess").mockRejectedValue(
    Object.assign(new Error("Administrator sign-in is required."), { status: 401 }),
  );
  vi.spyOn(workersApi, "listLocations").mockResolvedValue([
    { id: 1, parentId: null, slug: "harare", name: "Harare", locationType: "city" },
    { id: 2, parentId: 1, slug: "mbare", name: "Mbare", locationType: "suburb" },
    { id: 3, parentId: null, slug: "bulawayo", name: "Bulawayo", locationType: "city" },
  ]);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false })),
  );
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/workers");
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.documentElement.removeAttribute("data-theme");
  vi.unstubAllGlobals();
});

describe("SekayiWorkers initial shell", () => {
  it("serializes subcategory IDs into the public provider-list request", async () => {
    vi.mocked(workersApi.listProviders).mockRestore();
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => "0" },
      json: async () => [],
    });
    vi.stubGlobal("fetch", fetch);

    await workersApi.listProviders({
      search: "water tank",
      categoryId: "plumbing-water-systems",
      subcategoryId: 42,
      location: "Mbare",
      limit: 50,
      offset: 0,
    });

    expect(String(fetch.mock.calls[0][0])).toContain("subcategoryId=42");
  });

  it("shows Coming Soon for an embedded Jobs route instead of mounting the Jobs module", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<WorkersApp initialTab="jobs" />);

    expect(screen.getByTestId("sekayi-jobs-coming-soon")).toBeTruthy();
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.getByTestId("tab-workers-jobs").getAttribute("aria-selected")).toBe("true");
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/api/jobs/"))).toHaveLength(0);
  });

  it("keeps the Workers Jobs tab in Coming Soon without Jobs requests", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    render(<WorkersApp />);

    await user.click(screen.getByTestId("tab-workers-jobs"));

    expect(screen.getByTestId("sekayi-jobs-coming-soon")).toBeTruthy();
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/api/jobs/"))).toHaveLength(0);
  });

  it("does not show the Admin footer link unless the server confirms administrator access", async () => {
    render(<WorkersApp />);

    await waitFor(() => {
      expect(workersApi.checkAdminAccess).toHaveBeenCalled();
    });
    expect(screen.queryByTestId("link-workers-admin")).toBeNull();
  });

  it("shows the Admin footer link only after server-side administrator verification", async () => {
    vi.spyOn(workersApi, "checkAdminAccess").mockResolvedValue({
      authorized: true,
    });
    render(<WorkersApp />);

    const link = await screen.findByTestId("link-workers-admin");
    expect(link.getAttribute("href")).toBe("/admin/workers-applications");
  });

  it("rechecks administrator access when returning to the Workers page", async () => {
    const accessCheck = vi
      .spyOn(workersApi, "checkAdminAccess")
      .mockRejectedValueOnce(
        Object.assign(new Error("Administrator sign-in is required."), {
          status: 401,
        }),
      )
      .mockResolvedValue({ authorized: true });
    render(<WorkersApp />);

    await waitFor(() => expect(accessCheck).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("link-workers-admin")).toBeNull();

    window.dispatchEvent(new Event("pageshow"));

    const link = await screen.findByTestId("link-workers-admin");
    expect(link.getAttribute("href")).toBe("/admin/workers-applications");
    expect(accessCheck).toHaveBeenCalledTimes(2);
  });

  it("opens the shared service navigation and marks Jobs as the current service", async () => {
    render(<WorkersApp />);
    const user = userEvent.setup();
    await user.click(screen.getByTestId("tab-workers-jobs"));
    await user.click(screen.getByTestId("services-toggle-jobs-floating"));
    expect(screen.getByTestId("service-switcher-market").getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-switcher-workers").getAttribute("href")).toBe("/workers");
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("href")).toBe("/jobs");
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("aria-current")).toBe("page");
  });

  it("shows the approved About footer and verified Market support contacts", () => {
    render(<WorkersApp />);

    const footer = screen.getByRole("contentinfo", {
      name: "About SekayiWorkers",
    });
    expect(footer.textContent).toContain("Work • Skills • Opportunities");
    expect(footer.textContent).toContain(
      "SekayiWorkers is a Zimbabwean services and work-opportunities platform connecting customers with skilled service providers and helping professionals showcase their skills.",
    );
    expect(footer.textContent).toContain(
      "Our mission is to make it easier for Zimbabweans to find services, discover skilled workers and access work opportunities.",
    );
    expect(
      screen.getByRole("heading", { name: "For Customers" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "For Service Providers" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "For Job Seekers" }),
    ).toBeTruthy();
    expect(footer.textContent).toContain(
      "Discover employment opportunities as the Jobs platform becomes available.",
    );
    expect(
      screen.getByRole("link", { name: "+263 779 701 742" }).getAttribute("href"),
    ).toBe("tel:+263779701742");
    expect(
      screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href"),
    ).toBe("https://wa.me/263779701742");
    expect(
      screen.getByRole("link", { name: "chidzere777@gmail.com" }).getAttribute("href"),
    ).toBe("mailto:chidzere777@gmail.com");
    expect(footer.textContent).toContain("© 2026 Sekayi");
    expect(footer.textContent).toContain("A Sekayi platform");
  });

  it("shows the updated SekayiWorkers home and opens the existing search from the header", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    expect(screen.getByRole("img", { name: "Sekayi" })).toBeTruthy();
    expect(screen.getByText("Simple • Local • Trusted")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "SekayiWorkers" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Hire trusted workers across Zimbabwe • Harare, Bulawayo & more",
      ),
    ).toBeTruthy();
    expect(screen.getByTestId("button-find-workers")).toBeTruthy();
    expect(screen.getByTestId("button-find-workers").textContent).toContain(
      "Find Workers",
    );
    expect(screen.queryByText("Post a Job")).toBeNull();
    expect(
      screen.queryByRole("searchbox", {
        name: "Search workers or services",
      }),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Search workers" }));
    expect(
      screen.getByRole("button", { name: "Close worker search" }).getAttribute(
        "aria-expanded",
      ),
    ).toBe("true");
    const searchInput = screen.getByRole("searchbox", {
      name: "Search workers or services",
    });
    expect(document.activeElement).toBe(searchInput);
    expect(screen.getByRole("combobox", { name: "Service area" }).value).toBe(
      "Harare",
    );
    await user.click(screen.getByTestId("services-toggle-workers-floating"));
    const marketShortcut = screen.getByTestId("service-switcher-market");
    expect(marketShortcut.getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("href")).toBe("/jobs");
    expect(document.querySelector(".workers-market-return")).toBeNull();
    expect(await screen.findByText("No providers in Harare")).toBeTruthy();
    expect(
      screen.getByText(
        /no sample workers, ratings, prices, or distances are inferred/i,
      ),
    ).toBeTruthy();
  });

  it("preserves the search draft when the compact header panel closes", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    await user.click(screen.getByRole("button", { name: "Search workers" }));
    const input = screen.getByRole("searchbox", {
      name: "Search workers or services",
    });
    await user.type(input, "pipe installation");
    await user.click(screen.getByRole("button", { name: "Close worker search" }));
    expect(
      screen.queryByRole("searchbox", {
        name: "Search workers or services",
      }),
    ).toBeNull();

    await user.click(screen.getByRole("button", { name: "Search workers" }));
    expect(
      screen.getByRole("searchbox", {
        name: "Search workers or services",
      }).value,
    ).toBe("pipe installation");
  });

  it("combines submitted search, category, and supported-area filters, then clears search only", async () => {
    const user = userEvent.setup();
    const listProviders = vi.mocked(workersApi.listProviders);
    render(<WorkersApp />);

    await user.click(
      screen.getByRole("button", { name: /Building & Construction/ }),
    );
    await waitFor(() => {
      expect(listProviders.mock.calls.at(-1)[0].categoryId).toBe(
        SERVICE_CATEGORIES[0].id,
      );
    });
    await user.click(screen.getByRole("button", { name: "Search workers" }));
    const requestsBeforeTyping = listProviders.mock.calls.length;
    await user.type(
      screen.getByRole("searchbox", { name: "Search workers or services" }),
      "Mbare",
    );
    expect(listProviders.mock.calls).toHaveLength(requestsBeforeTyping);
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Service area" }),
      "Mbare",
    );

    await waitFor(() => {
      const [params] = listProviders.mock.calls.at(-1);
      expect(params).toMatchObject({
        search: "Mbare",
        categoryId: SERVICE_CATEGORIES[0].id,
        location: "Mbare",
        limit: 50,
        offset: 0,
      });
    });
    expect(
      screen.getByRole("option", { name: "Mbare, Harare" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", {
        name: "Building & Construction providers",
      }),
    ).toBeTruthy();
    expect(screen.getByText("Search: “Mbare”")).toBeTruthy();

    await user.click(
      screen.getByRole("button", {
        name: "Clear provider or service search",
      }),
    );
    await waitFor(() => {
      const [params] = listProviders.mock.calls.at(-1);
      expect(params).toMatchObject({
        search: undefined,
        categoryId: SERVICE_CATEGORIES[0].id,
        location: "Mbare",
      });
    });
  });

  it("counts results accurately and sorts only the current API page", async () => {
    const user = userEvent.setup();
    const listProviders = vi.mocked(workersApi.listProviders);
    const firstPage = Array.from({ length: 50 }, (_, index) => ({
      id: `provider-${index + 1}`,
      identity: {
        name:
          index === 0
            ? "Zulu"
            : index === 1
              ? "Alpha"
              : `Provider ${String(index + 1).padStart(2, "0")}`,
        image: null,
      },
      skills: [],
      serviceAreas: [],
      experience: index + 1,
    }));
    listProviders.mockImplementation(async (params) =>
      params.offset === 0
        ? { items: firstPage, total: 51 }
        : {
            items: [
              {
                id: "provider-51",
                identity: { name: "Provider 51", image: null },
                skills: [],
                serviceAreas: [],
                experience: 51,
              },
            ],
            total: 51,
          },
    );
    render(<WorkersApp />);

    expect(
      await screen.findByText("Showing 1–50 of 51 providers"),
    ).toBeTruthy();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Sort current page" }),
      "name",
    );
    expect(
      document.querySelector(".workers-provider-card h3").textContent,
    ).toBe("Alpha");

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Sort current page" }),
      "experience",
    );
    expect(
      document.querySelector(".workers-provider-card h3").textContent,
    ).toBe("Provider 50");
    await user.click(screen.getByTestId("button-provider-next-page"));
    expect(
      await screen.findByText("Showing 51–51 of 51 providers"),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Provider 51" }),
    ).toBeTruthy();
    expect(listProviders.mock.calls.at(-1)[0].offset).toBe(50);
    expect(
      screen.getByText("Page 2 of 2. Sorting applies to this page."),
    ).toBeTruthy();
  });

  it("shows provider loading, location-specific empty, and recoverable error states", async () => {
    const user = userEvent.setup();
    const listProviders = vi.mocked(workersApi.listProviders);
    let resolveInitial;
    listProviders
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveInitial = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error("Provider directory unavailable."))
      .mockResolvedValue({ items: [], total: 0 });
    render(<WorkersApp />);

    expect(screen.getByRole("heading", { name: "Loading providers" })).toBeTruthy();
    resolveInitial({ items: [], total: 0 });
    expect(await screen.findByText("No providers in Harare")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Search workers" }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Service area" }),
      "Bulawayo",
    );
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      expect.stringContaining("Provider directory unavailable."),
    );
    expect(screen.getByText("Provider count unavailable")).toBeTruthy();
    await user.click(screen.getByTestId("button-retry-provider-search"));
    expect(await screen.findByText("No providers in Bulawayo")).toBeTruthy();
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Service area" }),
      "",
    );
    expect(await screen.findByText("No providers registered yet")).toBeTruthy();
  });

  it("shows six categories initially and expands the ordered category list without navigation", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    const categoryGroup = screen.getByRole("group", {
      name: "Approved service categories",
    });
    const readCategoryNames = () =>
      Array.from(
        categoryGroup.querySelectorAll("button .workers-category-name"),
        (node) => node.textContent,
      );
    expect(readCategoryNames()).toEqual(
      SERVICE_CATEGORIES.slice(0, 6).map((category) => category.name),
    );
    const expand = screen.getByTestId("button-toggle-all-categories");
    expect(expand.textContent).toBe("View All");
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    await user.click(expand);
    expect(readCategoryNames()).toEqual(
      SERVICE_CATEGORIES.map((category) => category.name),
    );
    expect(expand.textContent).toBe("Show Less");
    expect(expand.getAttribute("aria-expanded")).toBe("true");
    await user.click(expand);
    expect(readCategoryNames()).toEqual(
      SERVICE_CATEGORIES.slice(0, 6).map((category) => category.name),
    );
    await user.click(screen.getByTestId("button-toggle-all-categories"));
    for (const category of SERVICE_CATEGORIES) {
      const button = screen.getByTestId(`button-category-${category.id}`);
      await user.click(button);
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(
        screen.getByRole("heading", {
          name: `${category.name} providers`,
        }),
      ).toBeTruthy();
      await user.click(button);
    }
    expect(
      SERVICE_CATEGORIES.every((category) =>
        Array.isArray(category.subcategories),
      ),
    ).toBe(true);
    expect(
      screen.queryByRole("button", { name: /Preview profile layout/ }),
    ).toBeNull();
  });

  it("filters providers by the selected category while keeping the approved category list intact", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    await user.click(
      screen.getByRole("button", { name: /Plumbing & Water Systems/ }),
    );
    expect(
      screen.getByRole("heading", {
        name: "Plumbing & Water Systems providers",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "No providers in this category" }),
    ).toBeTruthy();
  });

  it("loads live subcategories and composes filters while resetting pagination", async () => {
    const user = userEvent.setup();
    const listProviders = vi.mocked(workersApi.listProviders);
    vi.mocked(workersApi.listCategories).mockResolvedValueOnce([
      {
        id: "plumbing-water-systems",
        name: "Live plumbing taxonomy",
        subcategories: [
          { id: 42, slug: "water-tanks", name: "Water tanks" },
          { id: 43, slug: "water-heaters", name: "Water heaters" },
        ],
      },
    ]);
    listProviders.mockImplementation(async (params) => ({
      items:
        params.offset === 0
          ? Array.from({ length: 50 }, (_, index) => ({
              id: `provider-${index + 1}`,
              identity: { name: `Provider ${index + 1}`, image: null },
              skills: [],
              serviceAreas: [],
            }))
          : [
              {
                id: "provider-51",
                identity: { name: "Provider 51", image: null },
                skills: [],
                serviceAreas: [],
              },
            ],
      total: 51,
    }));
    render(<WorkersApp />);

    await user.click(
      await screen.findByRole("button", { name: /Live plumbing taxonomy/ }),
    );
    const subcategory = await screen.findByRole("combobox", {
      name: "Subcategory",
    });
    expect(
      screen.getByRole("option", { name: "All subcategories" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("option", { name: "Water tanks" }),
    ).toBeTruthy();
    await user.click(screen.getByTestId("button-provider-next-page"));
    await screen.findByText("Showing 51–51 of 51 providers");

    await user.selectOptions(subcategory, "42");
    await waitFor(() => {
      expect(listProviders.mock.calls.at(-1)[0]).toMatchObject({
        categoryId: "plumbing-water-systems",
        subcategoryId: "42",
        offset: 0,
      });
    });

    await user.click(screen.getByRole("button", { name: "Search workers" }));
    await user.type(
      screen.getByRole("searchbox", { name: "Search workers or services" }),
      "water tank",
    );
    await user.click(screen.getByRole("button", { name: "Search", exact: true }));
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Service area" }),
      "Mbare",
    );
    await waitFor(() => {
      expect(listProviders.mock.calls.at(-1)[0]).toMatchObject({
        search: "water tank",
        categoryId: "plumbing-water-systems",
        subcategoryId: "42",
        location: "Mbare",
        limit: 50,
        offset: 0,
      });
    });
  });

  it("keeps category, search, and location discovery available if taxonomy loading fails", async () => {
    const user = userEvent.setup();
    vi.mocked(workersApi.listCategories).mockRejectedValueOnce(
      new Error("Taxonomy unavailable."),
    );
    render(<WorkersApp />);

    expect(
      await screen.findByText(/Live taxonomy is unavailable/),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: /Plumbing & Water Systems/ }),
    );
    expect(screen.getByRole("button", { name: /Plumbing & Water Systems/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Search workers" }));
    expect(
      screen.getByRole("searchbox", { name: "Search workers or services" }),
    ).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Service area" })).toBeTruthy();
  });

  it("shows a subcategory-specific empty state when no providers match", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);
    await user.click(
      await screen.findByRole("button", { name: /Plumbing & Water Systems/ }),
    );
    await user.selectOptions(
      await screen.findByRole("combobox", { name: "Subcategory" }),
      "42",
    );
    expect(
      await screen.findByRole("heading", {
        name: "No providers in this subcategory",
      }),
    ).toBeTruthy();
  });

  it("searches provider or service terms, shows honest empty results and supports reset", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    await user.click(screen.getByRole("button", { name: "Search workers" }));
    await user.type(
      screen.getByRole("searchbox", { name: "Search workers or services" }),
      "unlisted skill",
    );
    await user.click(
      screen.getByRole("button", { name: "Search", exact: true }),
    );

    expect(screen.getByText("Search: “unlisted skill”")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "No providers match this search" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Reset filters/ }));
    expect(screen.queryByText("Search: “unlisted skill”")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Service area" }).value).toBe(
      "Harare",
    );
  });

  it("keeps discovery focused on the actual provider directory", () => {
    render(<WorkersApp />);
    expect(
      screen.getByRole("heading", { name: "Service providers" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Preview profile layout" }),
    ).toBeNull();
    expect(screen.queryByText("See what a provider profile can hold")).toBeNull();
  });

  it("matches multiple skills across categories and location areas", () => {
    const record = {
      identity: { name: "Test fixture only" },
      introduction: "Fixture introduction",
      primaryLocation: "Harare",
      serviceAreas: ["Chitungwiza"],
      skills: [
        {
          categoryId: SERVICE_CATEGORIES[0].id,
          categoryName: SERVICE_CATEGORIES[0].name,
          serviceName: "Blockwork",
        },
        {
          categoryId: SERVICE_CATEGORIES[2].id,
          categoryName: SERVICE_CATEGORIES[2].name,
          serviceName: "Pipe repairs",
          subcategory: "Emergency call-outs",
        },
      ],
    };
    expect(
      providerMatches(record, {
        search: "pipe",
        categoryId: SERVICE_CATEGORIES[2].id,
        location: "Harare",
      }),
    ).toBe(true);
    expect(
      providerMatches(record, {
        search: "emergency",
        categoryId: SERVICE_CATEGORIES[0].id,
        location: "Harare",
      }),
    ).toBe(true);
    expect(
      providerMatches(record, {
        search: "Chitungwiza",
        categoryId: SERVICE_CATEGORIES[0].id,
        location: "Harare",
      }),
    ).toBe(true);
  });

  it("renders complete multi-skill profiles and only the supplied verification level", () => {
    const record = {
      ...PROFILE_PREVIEW,
      providerType: "Individual professional",
      identity: { name: "Test fixture only", image: null },
      introduction: "Fixture description.",
      generalLocation: "Harare",
      primaryLocation: "Harare",
      skills: [
        {
          categoryId: SERVICE_CATEGORIES[0].id,
          categoryName: SERVICE_CATEGORIES[0].name,
          serviceName: "Blockwork",
          experienceYears: 6,
        },
        {
          categoryId: SERVICE_CATEGORIES[2].id,
          categoryName: SERVICE_CATEGORIES[2].name,
          serviceName: "Pipe repairs",
          subcategory: "Water line repair",
        },
      ],
      serviceAreas: ["Chitungwiza", "Norton"],
      deliveryModes: ["Travels to customers"],
      experience: 6,
      qualifications: ["Trade certificate"],
      businessInformation: "Fixture business details",
      availability: "Availability fixture",
      verificationStatus: "identity-verified",
    };
    render(<ProviderProfile provider={record} />);
    expect(
      screen.getByRole("heading", { name: "Test fixture only" }),
    ).toBeTruthy();
    expect(screen.getByText("Blockwork")).toBeTruthy();
    expect(screen.getByText("Pipe repairs")).toBeTruthy();
    expect(screen.getByText("Water line repair")).toBeTruthy();
    expect(screen.getByText("6 years in this service")).toBeTruthy();
    expect(screen.getAllByText("Harare")).toHaveLength(2);
    expect(screen.getByText("Travels to customers")).toBeTruthy();
    expect(screen.getByText("Fixture business details")).toBeTruthy();
    expect(screen.getByText("Availability fixture")).toBeTruthy();
    expect(screen.getByText("Chitungwiza, Norton")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Provider-supplied qualifications" }),
    ).toBeTruthy();
    expect(
      screen.getByText("Supplied by this provider; not verified by Sekayi."),
    ).toBeTruthy();
    expect(screen.getByText("Trade certificate")).toBeTruthy();
    expect(screen.getByText("TF", { selector: ".workers-profile-initials" })).toBeTruthy();
    expect(screen.getAllByText("Identity Verified")).toHaveLength(2);
    expect(screen.getAllByText("Completed")).toHaveLength(1);
    expect(screen.getAllByText("Status not supplied")).toHaveLength(2);
    expect(
      screen.getByText(
        /Identity verification does not guarantee service quality/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Request a Service/ }).disabled,
    ).toBe(true);
  });

  it("shows only explicitly supplied public contact and labels it unverified", () => {
    const record = {
      ...PROFILE_PREVIEW,
      providerType: "Individual professional",
      identity: { name: "Test provider", image: null },
      publicContact: {
        phone: "+263771234567",
        whatsapp: "+263772222222",
        verified: false,
      },
    };
    render(<ProviderProfile provider={record} />);

    expect(screen.getByTestId("link-provider-phone").getAttribute("href")).toBe(
      "tel:+263771234567",
    );
    expect(
      screen.getByTestId("link-provider-whatsapp").getAttribute("href"),
    ).toBe("https://wa.me/263772222222");
    expect(
      screen.getByText(/have not been verified by Sekayi/i),
    ).toBeTruthy();
  });

  it("does not show contact links when public contact was not supplied", () => {
    const record = {
      ...PROFILE_PREVIEW,
      identity: { name: "Contact-free fixture", image: null },
      providerType: "",
      generalLocation: "",
      primaryLocation: "",
      introduction: "",
      skills: [],
      serviceAreas: [],
      deliveryModes: [],
      experience: null,
      qualifications: [],
      publicContact: null,
      verificationStatus: null,
    };
    render(<ProviderProfile provider={record} />);

    expect(
      screen.getByText("No direct contact details are available for this provider."),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "About this provider" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Skills & services" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Service areas" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Experience & details" })).toBeNull();
    expect(document.querySelector(".workers-qualification-list")).toBeNull();
    expect(document.querySelector(".workers-verification-panel")).toBeNull();
    expect(
      screen.getByText("No verification status supplied. No level is shown as earned."),
    ).toBeTruthy();
    expect(screen.queryByTestId("link-provider-phone")).toBeNull();
    expect(screen.queryByTestId("link-provider-whatsapp")).toBeNull();
    expect(
      screen.getByText("No verification status supplied. No level is shown as earned."),
    ).toBeTruthy();
  });

  it("renders review summaries and published reviews only when they contain valid data", () => {
    const provider = {
      ...PROFILE_PREVIEW,
      identity: { name: "Reviewed provider", image: null },
      reviewSummary: { count: 2, averageRating: 4.5 },
      reviews: [
        { id: 1, rating: 5, comment: "Clear communication and careful work." },
        { id: 2, rating: 3, comment: "" },
      ],
    };
    render(
      <ProviderProfile
        provider={provider}
        onRequestService={() => {}}
      />,
    );

    expect(
      screen.getByRole("region", { name: "Ratings and reviews" }),
    ).toBeTruthy();
    expect(screen.getByText("4.5 / 5")).toBeTruthy();
    expect(
      document.querySelector(".workers-review-summary").textContent,
    ).toContain("2 reviews");
    expect(screen.getByText("Clear communication and careful work.")).toBeTruthy();
    expect(screen.getByText("5 / 5")).toBeTruthy();

    cleanup();
    render(
      <ProviderProfile
        provider={{
          ...PROFILE_PREVIEW,
          reviewSummary: { count: 0, averageRating: 7 },
          reviews: [
            { id: 3, rating: 0, comment: "Invalid rating should not render." },
          ],
        }}
      />,
    );
    expect(
      screen.queryByRole("region", { name: "Ratings and reviews" }),
    ).toBeNull();
    expect(screen.queryByText("Invalid rating should not render.")).toBeNull();
    expect(screen.queryByText("0 reviews")).toBeNull();

    cleanup();
    render(<ProviderProfile provider={PROFILE_PREVIEW} />);
    expect(
      screen.queryByRole("region", { name: "Ratings and reviews" }),
    ).toBeNull();
  });

  it("keeps the mobile reading sequence clear and contact keyboard-accessible", async () => {
    const user = userEvent.setup();
    render(
      <ProviderProfile
        provider={{
          ...PROFILE_PREVIEW,
          identity: { name: "Accessible provider", image: null },
          skills: [
            {
              categoryId: "plumbing",
              categoryName: "Plumbing",
              serviceName: "Pipe repairs",
              experienceYears: 4,
            },
          ],
          publicContact: {
            phone: "+263771234567",
            whatsapp: null,
            verified: false,
          },
          availability: "Weekdays",
          qualifications: ["Trade certificate"],
          deliveryModes: ["Travels to customers"],
          serviceAreas: ["Norton"],
        }}
      />,
    );

    const core = screen.getByTestId("provider-profile-core");
    const contact = screen.getByRole("region", { name: "Contact provider" });
    const details = screen.getByTestId("provider-profile-details");
    expect(core.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(contact.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Skills & services" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "When they work" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Provider-supplied qualifications" })).toBeTruthy();
    const serviceDelivery = screen.getByText("Service delivery", {
      selector: "dt",
    });
    expect(serviceDelivery.closest("dl")).toBeTruthy();

    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByTestId("button-back-to-provider-directory"),
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByTestId("link-provider-phone"));
  });

  it("uses a supplied photo and does not claim an absent verification level", () => {
    const record = {
      ...PROFILE_PREVIEW,
      providerType: "",
      identity: { name: "Photo fixture", image: "/fixture-provider.jpg" },
      verificationStatus: null,
    };
    render(<ProviderProfile provider={record} />);

    expect(
      document.querySelector(".workers-profile-avatar img").getAttribute("src"),
    ).toBe("/fixture-provider.jpg");
    expect(
      screen.queryByText("Registered", {
        selector: ".workers-verification-chip",
      }),
    ).toBeNull();
    expect(screen.getByText(/No verification status supplied/)).toBeTruthy();
  });

  it("provider cards display supplied data and do not invent metrics", () => {
    const record = {
      id: "fixture",
      providerType: "Business",
      identity: { name: "Fixture listing", image: null },
      introduction: "Only used by this test.",
      skills: [
        {
          categoryId: SERVICE_CATEGORIES[0].id,
          categoryName: SERVICE_CATEGORIES[0].name,
          serviceName: "Masonry",
          experienceYears: 4,
        },
      ],
      generalLocation: "Harare",
      serviceAreas: ["Norton"],
      experience: 4,
      availability: "Weekdays",
      verificationStatus: "identity-verified",
    };
    render(<ProviderCard provider={record} />);
    expect(screen.getByText("Fixture listing")).toBeTruthy();
    expect(screen.getByText("Masonry")).toBeTruthy();
    expect(screen.getByText("Building & Construction")).toBeTruthy();
    expect(screen.getByText("Also covers Norton")).toBeTruthy();
    expect(screen.getByText("4 yrs experience")).toBeTruthy();
    expect(screen.getByText("Weekdays")).toBeTruthy();
    expect(screen.getByText("Identity Verified")).toBeTruthy();
    expect(screen.getByRole("button", { name: "View profile" })).toBeTruthy();
    expect(screen.queryByText(/rating|reviews|price|jobs/i)).toBeNull();
  });

  it("does not show availability or verification claims when a provider has not supplied them", () => {
    render(
      <ProviderCard
        provider={{
          id: "sparse-fixture",
          identity: { name: "Sparse fixture", image: null },
          skills: [],
          serviceAreas: [],
          verificationStatus: null,
        }}
      />,
    );

    expect(screen.getByText("Skills not supplied")).toBeTruthy();
    expect(screen.getByText("Location not supplied")).toBeTruthy();
    expect(screen.queryByText(/available|verified|experience/i)).toBeNull();
    expect(screen.getByRole("button", { name: "View profile" })).toBeTruthy();
  });

  it("keeps provider profile and optional selection actions connected", async () => {
    const user = userEvent.setup();
    const provider = {
      id: "action-fixture",
      identity: { name: "Action fixture", image: null },
      skills: [],
      serviceAreas: [],
    };
    const onViewProfile = vi.fn();
    const onToggleSelect = vi.fn();
    render(
      <ProviderCard
        provider={provider}
        onViewProfile={onViewProfile}
        onToggleSelect={onToggleSelect}
      />,
    );

    await user.click(screen.getByRole("button", { name: "View profile" }));
    await user.click(screen.getByRole("button", { name: "Select" }));
    expect(onViewProfile).toHaveBeenCalledWith(provider);
    expect(onToggleSelect).toHaveBeenCalledWith(provider);
  });

  it("opens the current public provider profile without exposing private contact fields", async () => {
    const user = userEvent.setup();
    vi.mocked(workersApi.listProviders).mockResolvedValue({
      total: 1,
      items: [
        {
          id: "public-provider",
          identity: { name: "Published plumber", image: null },
          skills: [
            {
              categoryId: SERVICE_CATEGORIES[2].id,
              categoryName: SERVICE_CATEGORIES[2].name,
              serviceName: "Pipe installation",
            },
          ],
          generalLocation: "Harare",
          serviceAreas: ["Mbare"],
          verificationStatus: "registered",
        },
      ],
    });
    const getProvider = vi.spyOn(workersApi, "getProvider").mockResolvedValue({
      id: "public-provider",
      identity: { name: "Published plumber", image: null },
      providerType: "Individual professional",
      introduction: "Water repairs and pipe installation.",
      generalLocation: "Harare",
      skills: [
        {
          categoryId: SERVICE_CATEGORIES[2].id,
          categoryName: SERVICE_CATEGORIES[2].name,
          serviceName: "Pipe installation",
        },
      ],
      serviceAreas: ["Mbare"],
      verificationStatus: "registered",
      publicContact: null,
      privatePhone: "+263771111111",
    });
    render(<WorkersApp />);

    await user.click(await screen.findByRole("button", { name: "View profile" }));
    expect(getProvider).toHaveBeenCalledOnce();
    expect(getProvider).toHaveBeenCalledWith("public-provider");
    expect(
      await screen.findByRole("heading", { name: "Published plumber" }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe("/workers/providers/public-provider");
    expect(screen.getByText("Pipe installation")).toBeTruthy();
    expect(screen.getByText("Mbare")).toBeTruthy();
    expect(screen.queryByText("+263771111111")).toBeNull();
    expect(
      screen.getByText("No direct contact details are available for this provider."),
    ).toBeTruthy();
  });

  it("loads a public provider profile from a direct URL", async () => {
    const providerId = "11111111-1111-4111-8111-111111111111";
    window.history.replaceState({}, "", `/workers/providers/${providerId}`);
    const getProvider = vi.spyOn(workersApi, "getProvider").mockResolvedValue({
      id: providerId,
      identity: { name: "Deep-linked provider", image: null },
      skills: [],
      serviceAreas: [],
      publicContact: null,
    });

    render(<WorkersApp />);

    expect(
      await screen.findByRole("heading", { name: "Deep-linked provider" }),
    ).toBeTruthy();
    expect(getProvider).toHaveBeenCalledWith(providerId);
  });

  it("reloads a directly linked profile when the Workers app remounts", async () => {
    const providerId = "22222222-2222-4222-8222-222222222222";
    window.history.replaceState({}, "", `/workers/providers/${providerId}`);
    const getProvider = vi.spyOn(workersApi, "getProvider").mockResolvedValue({
      id: providerId,
      identity: { name: "Refresh-safe provider", image: null },
      skills: [],
      serviceAreas: [],
      publicContact: null,
    });

    const firstRender = render(<WorkersApp />);
    expect(
      await screen.findByRole("heading", { name: "Refresh-safe provider" }),
    ).toBeTruthy();
    firstRender.unmount();

    render(<WorkersApp />);
    expect(
      await screen.findByRole("heading", { name: "Refresh-safe provider" }),
    ).toBeTruthy();
    expect(getProvider).toHaveBeenCalledTimes(2);
  });

  it("keeps browser back and forward synchronized with profile and discovery", async () => {
    const user = userEvent.setup();
    const providerId = "33333333-3333-4333-8333-333333333333";
    vi.mocked(workersApi.listProviders).mockResolvedValue({
      total: 1,
      items: [{
        id: providerId,
        identity: { name: "History provider", image: null },
        skills: [],
        serviceAreas: [],
      }],
    });
    const getProvider = vi.spyOn(workersApi, "getProvider").mockResolvedValue({
      id: providerId,
      identity: { name: "History provider", image: null },
      skills: [],
      serviceAreas: [],
      publicContact: null,
    });

    render(<WorkersApp />);
    await user.click(await screen.findByRole("button", { name: "View profile" }));
    expect(window.location.pathname).toBe(`/workers/providers/${providerId}`);
    expect(
      await screen.findByRole("heading", { level: 2, name: "History provider" }),
    ).toBeTruthy();

    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe("/workers"));
    expect(await screen.findByRole("heading", { name: "Service providers" })).toBeTruthy();
    expect(
      screen.queryByRole("heading", { level: 2, name: "History provider" }),
    ).toBeNull();

    act(() => window.history.forward());
    await waitFor(() =>
      expect(window.location.pathname).toBe(`/workers/providers/${providerId}`),
    );
    expect(
      await screen.findByRole("heading", { level: 2, name: "History provider" }),
    ).toBeTruthy();
    expect(getProvider).toHaveBeenCalledTimes(2);
  });

  it("shows a not-found error for invalid or missing provider URLs and returns to discovery", async () => {
    const user = userEvent.setup();
    const getProvider = vi
      .spyOn(workersApi, "getProvider")
      .mockRejectedValue(new Error("Provider profile not found."));

    for (const providerId of [
      "not-a-public-uuid",
      "44444444-4444-4444-8444-444444444444",
    ]) {
      window.history.replaceState({}, "", `/workers/providers/${providerId}`);
      const mounted = render(<WorkersApp />);
      const errorAlert = await screen.findByRole("alert");
      expect(errorAlert.textContent).toContain("Provider profile not found.");
      expect(getProvider).toHaveBeenLastCalledWith(providerId);
      await user.click(screen.getByRole("button", { name: "Back to directory" }));
      expect(window.location.pathname).toBe("/workers");
      mounted.unmount();
    }
  });

  it("provides the shared service switcher and preserves the shared theme preference", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    expect(screen.queryByRole("link", { name: "Return to SekayiMarket" })).toBeNull();
    expect(screen.queryByRole("link", { name: "SekayiMarket home" })).toBeNull();
    const bottomNav = screen.getByRole("navigation", {
      name: "SekayiWorkers customer navigation",
    });
    expect(bottomNav.querySelectorAll("button")).toHaveLength(4);
    expect(bottomNav.querySelector('[data-testid="bottom-nav-market"]')).toBeNull();
    await user.click(screen.getByTestId("services-toggle-workers-floating"));
    expect(screen.getByTestId("service-switcher-market").getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-switcher-workers").getAttribute("aria-current")).toBe("page");

    const themeToggle = screen.getByRole("button", {
      name: "Switch to dark mode",
    });
    await user.click(themeToggle);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(localStorage.getItem("sekayiTheme")).toBe("dark");
    });
  });

  it("lets visitors navigate between Discover, Sekayi Jobs, Account, and Provider Studio", async () => {
    const user = userEvent.setup();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<WorkersApp />);

    await user.click(screen.getByTestId("tab-workers-jobs"));
    expect(screen.getByTestId("sekayi-jobs-coming-soon")).toBeTruthy();
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/api/jobs/"))).toHaveLength(0);

    await user.click(screen.getByTestId("tab-workers-customer"));
    expect(screen.getByRole("heading", { name: "Sekayi Account" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Create Sekayi account/ }),
    ).toBeTruthy();

    await user.click(screen.getByTestId("tab-workers-provider"));
    expect(
      screen.getByRole("heading", { name: "Register as a service provider" }),
    ).toBeTruthy();

    await user.click(screen.getByTestId("tab-workers-discover"));
    expect(
      screen.getByRole("heading", { name: "SekayiWorkers" }),
    ).toBeTruthy();
  });

  it("offers the existing individual and business provider registration flow from the discovery hero", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    expect(screen.getByTestId("button-find-workers")).toBeTruthy();
    expect(screen.getByTestId("tab-workers-jobs")).toBeTruthy();
    expect(
      screen.getByText(
        "Skilled professionals and businesses can join SekayiWorkers and list their services.",
      ),
    ).toBeTruthy();

    await user.click(screen.getByTestId("button-register-provider"));

    expect(
      screen.getByRole("heading", { name: "Register as a service provider" }),
    ).toBeTruthy();
    const providerType = screen.getByLabelText("Provider type");
    expect(providerType.options[0].textContent).toBe("Individual professional");
    expect(providerType.options[1].textContent).toBe("Business");
  });

  it("keeps the icon-only service control floating above customer bottom navigation", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    expect(screen.getByRole("navigation", { name: "SekayiWorkers customer navigation" })).toBeTruthy();
    const services = screen.getByTestId("services-toggle-workers-floating");
    expect(services.closest(".workers-bottom-nav")).toBeNull();
    expect(services.parentElement.classList.contains("sekayi-service-switcher--floating")).toBe(true);
    expect(services.textContent.trim()).toBe("");
    expect(services.getAttribute("aria-label")).toBe("Open services");
    expect(services.getAttribute("title")).toBe("Open services");
    fireEvent.click(services);
    expect(screen.getByRole("button", { name: "Close services" }).getAttribute("title")).toBe("Close services");
    expect(screen.getByTestId("service-switcher-market").getAttribute("href")).toBe("/market");
    expect(screen.getByTestId("service-switcher-workers").getAttribute("href")).toBe("/workers");
    expect(screen.getByTestId("service-switcher-jobs").getAttribute("href")).toBe("/jobs");
    fireEvent.click(screen.getByTestId("services-toggle-workers-floating"));
    expect(screen.queryByRole("navigation", { name: "Choose a Sekayi service" })).toBeNull();
    expect(screen.getByTestId("bottom-nav-home").getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("button", { name: "Post a Job" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Messages" })).toBeNull();
    await user.click(screen.getByTestId("button-find-workers"));
    expect(screen.getByTestId("bottom-nav-workers").getAttribute("aria-current")).toBe("page");
    await user.click(screen.getByTestId("bottom-nav-home"));
    expect(screen.getByTestId("bottom-nav-home").getAttribute("aria-current")).toBe("page");
    await user.click(screen.getByTestId("bottom-nav-workers"));
    expect(screen.getByTestId("bottom-nav-workers").getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { name: "Service providers" })).toBeTruthy();

    await user.click(screen.getByTestId("bottom-nav-jobs"));
    expect(screen.getByTestId("sekayi-jobs-coming-soon")).toBeTruthy();
    expect(screen.getByTestId("bottom-nav-jobs").getAttribute("aria-current")).toBe("page");

    await user.click(screen.getByTestId("bottom-nav-account"));
    expect(screen.getByRole("heading", { name: "Sekayi Account" })).toBeTruthy();
    expect(screen.getByTestId("bottom-nav-account").getAttribute("aria-current")).toBe("page");
    expect(screen.queryByTestId("bottom-nav-messages")).toBeNull();

    await user.click(screen.getByTestId("tab-workers-jobs"));
    expect(screen.getByTestId("bottom-nav-jobs").getAttribute("aria-current")).toBe("page");
    await user.click(screen.getByTestId("tab-workers-provider"));
    expect(
      screen.queryByRole("navigation", {
        name: "SekayiWorkers customer navigation",
      }),
    ).toBeNull();
  });

  it("renders skills, service areas, and submit-for-review immediately after guest provider creation", async () => {
    const user = userEvent.setup();
    const createdProfile = {
      id: "11111111-1111-4111-8111-111111111111",
      providerTypeCode: "individual",
      identity: { name: "Tariro Plumbing" },
      businessName: "",
      introduction: "Harare plumbing repairs.",
      availability: "Mon-Sat",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "+263771000111",
      privateEmail: "",
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [],
    };
    const onAccountReady = vi.fn();
    vi.spyOn(workersApi, "createAccount").mockResolvedValue({
      account: { publicId: "acct-1", roles: ["customer"] },
      recoveryCode: "test-recovery-code-123456",
    });
    vi.spyOn(workersApi, "createMyProvider").mockResolvedValue(createdProfile);
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(createdProfile);
    vi.spyOn(workersApi, "listMyProviderRequests").mockResolvedValue([]);
    vi.spyOn(workersApi, "listMyProviderBookings").mockResolvedValue([]);

    render(
      <ProviderDashboard
        account={null}
        locations={[{ id: 3, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={onAccountReady}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/Public display name/i), "Tariro Plumbing");
    await user.type(screen.getByLabelText("Public phone"), "+263771000111");
    await user.click(
      screen.getByLabelText(/I agree to show the public phone and WhatsApp details/i),
    );
    await user.click(screen.getByTestId("button-save-provider-profile"));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Skills & categories" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Service coverage areas" })).toBeTruthy();
      expect(screen.getByRole("button", { name: /Submit for review/i })).toBeTruthy();
      expect(screen.getByTestId("box-provider-recovery-code").textContent).toContain(
        "test-recovery-code-123456",
      );
    });
    expect(onAccountReady).toHaveBeenCalledTimes(1);
    expect(workersApi.createMyProvider).toHaveBeenCalledTimes(1);
    expect(workersApi.createMyProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        publicPhone: "+263771000111",
        publicContactOptIn: true,
      }),
    );
  });

  it("creates a business provider draft through the existing account and profile APIs", async () => {
    const user = userEvent.setup();
    const createdProfile = {
      id: "22222222-2222-4222-8222-222222222222",
      providerTypeCode: "business",
      identity: { name: "Moyo Services" },
      businessName: "Moyo Electrical and Plumbing",
      introduction: "",
      availability: "",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "+263771000222",
      privateEmail: "admin@moyoservices.example",
      publicPhone: "+263772000222",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [],
    };
    vi.spyOn(workersApi, "createAccount").mockResolvedValue({
      account: { publicId: "acct-business", roles: ["customer"] },
      recoveryCode: "business-recovery-code-123456",
    });
    const createMyProvider = vi
      .spyOn(workersApi, "createMyProvider")
      .mockResolvedValue(createdProfile);
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(createdProfile);

    render(
      <ProviderDashboard
        account={null}
        locations={[{ id: 3, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await user.selectOptions(screen.getByLabelText("Provider type"), "business");
    await user.type(screen.getByLabelText(/Public display name/i), "Moyo Services");
    await user.type(
      screen.getByLabelText("Business name"),
      "Moyo Electrical and Plumbing",
    );
    await user.type(
      screen.getByLabelText(/Private phone/i),
      "+263771000222",
    );
    await user.type(
      screen.getByLabelText(/Private email/i),
      "admin@moyoservices.example",
    );
    await user.type(screen.getByLabelText("Public phone"), "+263772000222");
    expect(
      screen.getByLabelText(/I agree to show the public phone and WhatsApp details/i)
        .checked,
    ).toBe(false);
    await user.click(screen.getByTestId("button-save-provider-profile"));

    await waitFor(() => {
      expect(createMyProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          providerType: "business",
          publicName: "Moyo Services",
          businessName: "Moyo Electrical and Plumbing",
          privatePhone: "+263771000222",
          privateEmail: "admin@moyoservices.example",
          publicPhone: "+263772000222",
          publicContactOptIn: false,
        }),
      );
    });
    expect(workersApi.createAccount).toHaveBeenCalledTimes(1);
  });

  it("saves multiple skill categories and service coverage areas separately", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "33333333-3333-4333-8333-333333333333",
      providerTypeCode: "business",
      identity: { name: "Moyo Services" },
      businessName: "Moyo Electrical and Plumbing",
      introduction: "Local repair services.",
      availability: "Mon-Sat",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "+263771000333",
      privateEmail: "private@moyoservices.example",
      publicPhone: "+263772000333",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "draft",
      skills: [],
      serviceAreaDetails: [
        { slug: "harare", name: "Harare", coverageType: "primary" },
      ],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const replaceMySkills = vi
      .spyOn(workersApi, "replaceMySkills")
      .mockImplementation(async (skills) => ({
        skills: skills.map((skill) => ({
          categoryId: skill.categorySlug,
          categoryName:
            SERVICE_CATEGORIES.find((category) => category.id === skill.categorySlug)?.name ??
            skill.categorySlug,
          subcategoryId: skill.subcategoryId ?? null,
          subcategory:
            TEST_PROVIDER_CATEGORIES
              .find((category) => category.id === skill.categorySlug)
              ?.subcategories.find(
                (subcategory) => subcategory.id === skill.subcategoryId,
              )?.name ?? null,
          serviceName: skill.skillName,
          experienceYears: skill.experienceYears,
        })),
      }));
    const replaceMyServiceAreas = vi
      .spyOn(workersApi, "replaceMyServiceAreas")
      .mockResolvedValue({
        serviceAreas: ["Harare", "Chitungwiza"],
        serviceAreaDetails: [
          { slug: "harare", name: "Harare", coverageType: "primary" },
          {
            slug: "chitungwiza",
            name: "Chitungwiza",
            coverageType: "serves",
          },
        ],
      });

    render(
      <ProviderDashboard
        account={{ publicId: "acct-business" }}
        locations={[
          { id: 3, slug: "harare", name: "Harare", locationType: "city" },
          { id: 4, slug: "chitungwiza", name: "Chitungwiza", locationType: "city" },
          { id: 5, parentId: 3, slug: "mbare", name: "Mbare", locationType: "suburb" },
        ]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Private phone/i).value).toBe("+263771000333");
      expect(screen.getByLabelText(/Private email/i).value).toBe(
        "private@moyoservices.example",
      );
    });
    expect(screen.getByLabelText("Public phone").value).toBe("+263772000333");
    expect(
      screen.getByLabelText(/I agree to show the public phone and WhatsApp details/i)
        .checked,
    ).toBe(false);
    expect(screen.getByRole("option", { name: "Mbare, Harare" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Mbare, Harare" })).toBeTruthy();

    const categorySelect = screen.getByLabelText("Skill category");
    await user.selectOptions(categorySelect, SERVICE_CATEGORIES[1].id);
    await user.type(
      screen.getByPlaceholderText("Specific skill (e.g. Solar installation)"),
      "Solar installation",
    );
    await user.click(screen.getByRole("button", { name: "Add skill" }));

    await user.selectOptions(categorySelect, SERVICE_CATEGORIES[2].id);
    await user.selectOptions(
      screen.getByLabelText("New skill subcategory"),
      "42",
    );
    await user.type(
      screen.getByPlaceholderText("Specific skill (e.g. Solar installation)"),
      "Pipe repairs",
    );
    await user.click(screen.getByRole("button", { name: "Add skill" }));
    await user.click(screen.getByRole("button", { name: "Save skills" }));

    await waitFor(() => {
      expect(replaceMySkills).toHaveBeenCalledWith([
        {
          categorySlug: SERVICE_CATEGORIES[1].id,
          skillName: "Solar installation",
          experienceYears: null,
        },
        {
          categorySlug: SERVICE_CATEGORIES[2].id,
          skillName: "Pipe repairs",
          subcategoryId: 42,
          experienceYears: null,
        },
      ]);
      expect(screen.getByTestId("provider-save-feedback-skills").textContent).toBe(
        "Skills saved successfully.",
      );
    });
    expect(screen.getByText(/Solar installation/)).toBeTruthy();
    expect(screen.getByText(/Pipe repairs/)).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: "Chitungwiza" }));
    await user.click(screen.getByRole("button", { name: "Save coverage areas" }));

    await waitFor(() => {
      expect(replaceMyServiceAreas).toHaveBeenCalledWith([
        { locationSlug: "harare", coverageType: "primary" },
        { locationSlug: "chitungwiza", coverageType: "serves" },
      ]);
      expect(
        screen.getByTestId("provider-save-feedback-areas").textContent,
      ).toBe("Service coverage areas saved successfully.");
    });
    expect(screen.queryByTestId("provider-save-feedback-skills")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Chitungwiza" }).checked).toBe(true);
  });

  it("edits an existing skill subcategory without losing its experience", async () => {
    const user = userEvent.setup();
    const categoryId = SERVICE_CATEGORIES[2].id;
    const profile = {
      id: "skill-subcategory-provider",
      providerTypeCode: "individual",
      identity: { name: "Water Systems Provider" },
      status: "draft",
      skills: [{
        categoryId,
        serviceName: "Pipe repairs",
        subcategoryId: 42,
        subcategory: "Water tanks",
        experienceYears: 6,
      }],
      serviceAreaDetails: [],
      qualifications: [],
      deliveryModes: [],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const replaceMySkills = vi
      .spyOn(workersApi, "replaceMySkills")
      .mockImplementation(async (skills) => ({
        skills: skills.map((skill) => ({
          categoryId: skill.categorySlug,
          categoryName: "Plumbing & Water Systems",
          subcategoryId: skill.subcategoryId ?? null,
          subcategory:
            TEST_PROVIDER_CATEGORIES
              .find((category) => category.id === skill.categorySlug)
              ?.subcategories.find(
                (subcategory) => subcategory.id === skill.subcategoryId,
              )?.name ?? null,
          serviceName: skill.skillName,
          experienceYears: skill.experienceYears,
        })),
      }));

    render(
      <ProviderDashboard
        account={{ publicId: "acct-skill-subcategory" }}
        locations={[]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    const subcategory = await screen.findByLabelText(
      "Subcategory for Pipe repairs",
    );
    expect(subcategory.value).toBe("42");
    await user.selectOptions(subcategory, "43");
    await user.click(screen.getByRole("button", { name: "Save skills" }));

    await screen.findByTestId("provider-save-feedback-skills");
    expect(replaceMySkills).toHaveBeenCalledWith([
      {
        categorySlug: categoryId,
        skillName: "Pipe repairs",
        subcategoryId: 43,
        experienceYears: 6,
      },
    ]);
  });

  it("keeps the existing primary service area first when the server returns alphabetical order", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "primary-area-provider",
      providerTypeCode: "individual",
      identity: { name: "Coverage Provider" },
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [
        { slug: "avondale", name: "Avondale", coverageType: "serves" },
        { slug: "mbare", name: "Mbare", coverageType: "primary" },
      ],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const replaceMyServiceAreas = vi
      .spyOn(workersApi, "replaceMyServiceAreas")
      .mockResolvedValue({
        serviceAreas: ["Avondale", "Mbare"],
        serviceAreaDetails: [
          { slug: "avondale", name: "Avondale", coverageType: "serves" },
          { slug: "mbare", name: "Mbare", coverageType: "primary" },
        ],
      });

    render(
      <ProviderDashboard
        account={{ publicId: "acct-primary-area" }}
        locations={[
          { id: 2, slug: "avondale", name: "Avondale", locationType: "suburb" },
          { id: 3, slug: "mbare", name: "Mbare", locationType: "suburb" },
        ]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await screen.findByRole("checkbox", { name: "Mbare" });
    await user.click(screen.getByRole("button", { name: "Save coverage areas" }));

    expect(replaceMyServiceAreas).toHaveBeenCalledWith([
      { locationSlug: "mbare", coverageType: "primary" },
      { locationSlug: "avondale", coverageType: "serves" },
    ]);
  });

  it("promotes the first remaining selected area when the previous primary is removed", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "removed-primary-provider",
      providerTypeCode: "individual",
      identity: { name: "Coverage Provider" },
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [
        { slug: "avondale", name: "Avondale", coverageType: "serves" },
        { slug: "mbare", name: "Mbare", coverageType: "primary" },
      ],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const replaceMyServiceAreas = vi
      .spyOn(workersApi, "replaceMyServiceAreas")
      .mockResolvedValue({
        serviceAreas: ["Avondale"],
        serviceAreaDetails: [
          { slug: "avondale", name: "Avondale", coverageType: "primary" },
        ],
      });

    render(
      <ProviderDashboard
        account={{ publicId: "acct-removed-primary" }}
        locations={[
          { id: 2, slug: "avondale", name: "Avondale", locationType: "suburb" },
          { id: 3, slug: "mbare", name: "Mbare", locationType: "suburb" },
        ]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await screen.findByRole("checkbox", { name: "Mbare" });
    await user.click(screen.getByRole("checkbox", { name: "Mbare" }));
    await user.click(screen.getByRole("button", { name: "Save coverage areas" }));

    expect(replaceMyServiceAreas).toHaveBeenCalledWith([
      { locationSlug: "avondale", coverageType: "primary" },
    ]);
  });

  it("keeps coverage selections when the server response omits a selected area", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "coverage-response-provider",
      providerTypeCode: "individual",
      identity: { name: "Coverage Provider" },
      introduction: "",
      availability: "",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [
        { slug: "harare", name: "Harare", coverageType: "primary" },
      ],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const saveAreas = vi
      .spyOn(workersApi, "replaceMyServiceAreas")
      .mockResolvedValue({
        serviceAreas: ["Harare"],
        serviceAreaDetails: [
          { slug: "harare", name: "Harare", coverageType: "primary" },
        ],
      });
    render(
      <ProviderDashboard
        account={{ publicId: "acct-coverage-response" }}
        locations={[
          { id: 3, slug: "harare", name: "Harare", locationType: "city" },
          { id: 5, parentId: 3, slug: "mbare", name: "Mbare", locationType: "suburb" },
        ]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Public display name/i).value).toBe(
        "Coverage Provider",
      );
    });
    await user.click(screen.getByRole("checkbox", { name: "Mbare, Harare" }));
    await user.click(screen.getByRole("button", { name: "Save coverage areas" }));

    expect(
      await screen.findByText(/server did not confirm the selected service areas/i),
    ).toBeTruthy();
    expect(saveAreas).toHaveBeenCalledWith([
      { locationSlug: "harare", coverageType: "primary" },
      { locationSlug: "mbare", coverageType: "serves" },
    ]);
    expect(screen.getByRole("checkbox", { name: "Mbare, Harare" }).checked).toBe(
      true,
    );
    expect(screen.queryByTestId("provider-save-feedback-areas")).toBeNull();
  });

  it("does not report a skills save when the server omits submitted skills", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "william-provider",
      providerTypeCode: "individual",
      identity: { name: "William R" },
      introduction: "Plumber",
      status: "published",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      skills: [],
      serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const saveSkills = vi
      .spyOn(workersApi, "replaceMySkills")
      .mockResolvedValue({ skills: [] });
    const onSkillsSaved = vi.fn();

    render(
      <ProviderDashboard
        account={{ publicId: "acct-william" }}
        locations={[{ id: 3, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
        onSkillsSaved={onSkillsSaved}
      />,
    );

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

    expect(await screen.findByText(/server did not confirm the selected skills/i)).toBeTruthy();
    expect(saveSkills).toHaveBeenCalledWith([
      {
        categorySlug: "plumbing-water-systems",
        skillName: "Pipe repairs",
        experienceYears: null,
      },
    ]);
    expect(screen.getByText(/Pipe repairs/)).toBeTruthy();
    expect(screen.queryByTestId("provider-save-feedback-skills")).toBeNull();
    expect(onSkillsSaved).not.toHaveBeenCalled();
  });

  it("confirms profile saves temporarily without clearing persisted editing fields", async () => {
    const profile = {
      id: "44444444-4444-4444-8444-444444444444",
      providerTypeCode: "individual",
      identity: { name: "Tariro Plumbing" },
      introduction: "Plumbing and repairs.",
      availability: "Weekdays",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "+263771111111",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "pending_review",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const updateMyProvider = vi
      .spyOn(workersApi, "updateMyProvider")
      .mockResolvedValue(profile);
    render(
      <ProviderDashboard
        account={{ publicId: "acct-profile-feedback" }}
        locations={[{ id: 3, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Public display name/i).value).toBe("Tariro Plumbing");
    });
    const user = userEvent.setup();
    await user.click(screen.getByTestId("button-save-provider-profile"));

    expect(updateMyProvider).toHaveBeenCalledOnce();
    expect(screen.getByTestId("provider-save-feedback-profile").textContent).toBe(
      "Profile saved successfully.",
    );
    expect(screen.getByLabelText(/Public display name/i).value).toBe("Tariro Plumbing");
    expect(screen.getByLabelText(/Private phone/i).value).toBe("+263771111111");

    await new Promise((resolve) => setTimeout(resolve, 3100));
    expect(screen.queryByTestId("provider-save-feedback-profile")).toBeNull();
  });

  it("edits skill experience, qualifications, and service delivery from saved values", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "profile-completeness-provider",
      providerTypeCode: "individual",
      identity: { name: "Saved Provider" },
      businessName: "",
      introduction: "Provider-supplied introduction.",
      availability: "",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "published",
      skills: [
        {
          categoryId: "plumbing-water-systems",
          categoryName: "Plumbing & Water Systems",
          serviceName: "Pipe repairs",
          experienceYears: 4,
        },
      ],
      qualifications: ["Trade certificate"],
      deliveryModes: ["Travels to customers"],
      serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const replaceMySkills = vi
      .spyOn(workersApi, "replaceMySkills")
      .mockImplementation(async (skills) => ({
        skills: skills.map((skill) => ({
          categoryId: skill.categorySlug,
          categoryName: "Plumbing & Water Systems",
          subcategory: null,
          serviceName: skill.skillName,
          experienceYears: skill.experienceYears,
        })),
      }));
    const updateMyProvider = vi
      .spyOn(workersApi, "updateMyProvider")
      .mockImplementation(async (payload) => ({
        ...profile,
        ...payload,
        identity: { name: payload.publicName },
        providerTypeCode: payload.providerType,
        businessName: payload.businessName || "",
      }));
    const onSkillsSaved = vi.fn();
    const onProviderProfileSaved = vi.fn();

    render(
      <ProviderDashboard
        account={{ publicId: "acct-profile-completeness" }}
        locations={[{ id: 3, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
        onSkillsSaved={onSkillsSaved}
        onProviderProfileSaved={onProviderProfileSaved}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Qualification or training 1").value).toBe(
        "Trade certificate",
      );
    });
    await user.clear(screen.getByLabelText("Qualification or training 1"));
    await user.type(
      screen.getByLabelText("Qualification or training 1"),
      "Electrical apprenticeship",
    );
    await user.type(
      screen.getByLabelText("Add a qualification or training"),
      "Safety training",
    );
    await user.click(screen.getByRole("button", { name: "Add qualification" }));
    await user.click(screen.getByRole("checkbox", { name: "Works from own premises" }));
    await user.clear(
      screen.getByRole("spinbutton", { name: "Years of experience in Pipe repairs" }),
    );
    await user.type(
      screen.getByRole("spinbutton", { name: "Years of experience in Pipe repairs" }),
      "8",
    );

    await user.click(screen.getByRole("button", { name: "Save skills" }));
    await screen.findByTestId("provider-save-feedback-skills");
    expect(replaceMySkills).toHaveBeenCalledWith([
      {
        categorySlug: "plumbing-water-systems",
        skillName: "Pipe repairs",
        experienceYears: 8,
      },
    ]);
    expect(onSkillsSaved).toHaveBeenCalledOnce();

    await user.click(screen.getByTestId("button-save-provider-profile"));
    await screen.findByTestId("provider-save-feedback-profile");
    expect(updateMyProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        qualifications: ["Electrical apprenticeship", "Safety training"],
        deliveryModes: ["Travels to customers", "Works from own premises"],
      }),
    );
    expect(onProviderProfileSaved).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Qualification or training 1").value).toBe(
      "Electrical apprenticeship",
    );
    expect(screen.getByLabelText("Qualification or training 2").value).toBe(
      "Safety training",
    );
    expect(screen.getByRole("checkbox", { name: "Works from own premises" }).checked).toBe(
      true,
    );
  });

  it("does not confirm profile completeness fields absent from the save response", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "profile-save-mismatch",
      providerTypeCode: "individual",
      identity: { name: "Saved Provider" },
      introduction: "",
      availability: "",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "published",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const updateMyProvider = vi
      .spyOn(workersApi, "updateMyProvider")
      .mockResolvedValue(profile);

    render(
      <ProviderDashboard
        account={{ publicId: "acct-profile-mismatch" }}
        locations={[{ id: 3, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Public display name/i).value).toBe("Saved Provider");
    });
    await user.type(
      screen.getByLabelText("Add a qualification or training"),
      "Trade certificate",
    );
    await user.click(screen.getByRole("button", { name: "Add qualification" }));
    await user.click(screen.getByRole("checkbox", { name: "Travels to customers" }));
    await user.click(screen.getByTestId("button-save-provider-profile"));

    expect(
      await screen.findByText(/server did not confirm your qualifications and service delivery details/i),
    ).toBeTruthy();
    expect(updateMyProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        qualifications: ["Trade certificate"],
        deliveryModes: ["Travels to customers"],
      }),
    );
    expect(screen.getByLabelText("Qualification or training 1").value).toBe(
      "Trade certificate",
    );
    expect(screen.getByRole("checkbox", { name: "Travels to customers" }).checked).toBe(
      true,
    );
    expect(screen.queryByTestId("provider-save-feedback-profile")).toBeNull();
  });

  it("retains all form values and selections after each save fails", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "55555555-5555-4555-8555-555555555555",
      providerTypeCode: "individual",
      identity: { name: "Saved Provider" },
      introduction: "",
      availability: "",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    vi.spyOn(workersApi, "updateMyProvider").mockRejectedValue(
      new Error("Profile service is temporarily unavailable."),
    );
    vi.spyOn(workersApi, "replaceMySkills").mockRejectedValue(
      new Error("Skills could not be saved. Try again."),
    );
    vi.spyOn(workersApi, "replaceMyServiceAreas").mockRejectedValue(
      new Error("Coverage could not be saved. Try again."),
    );

    render(
      <ProviderDashboard
        account={{ publicId: "acct-save-errors" }}
        locations={[
          { id: 3, slug: "harare", name: "Harare", locationType: "city" },
          { id: 4, slug: "chitungwiza", name: "Chitungwiza", locationType: "city" },
        ]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Public display name/i).value).toBe("Saved Provider");
    });
    await user.clear(screen.getByLabelText(/Public display name/i));
    await user.type(screen.getByLabelText(/Public display name/i), "Updated Provider");
    await user.click(screen.getByTestId("button-save-provider-profile"));
    expect(await screen.findByText("Profile service is temporarily unavailable.")).toBeTruthy();
    expect(screen.getByLabelText(/Public display name/i).value).toBe("Updated Provider");
    expect(screen.queryByTestId("provider-save-feedback-profile")).toBeNull();

    await user.selectOptions(screen.getByLabelText("Skill category"), SERVICE_CATEGORIES[1].id);
    await user.type(
      screen.getByPlaceholderText("Specific skill (e.g. Solar installation)"),
      "Solar installation",
    );
    await user.click(screen.getByRole("button", { name: "Add skill" }));
    await user.click(screen.getByRole("button", { name: "Save skills" }));
    expect(await screen.findByText("Skills could not be saved. Try again.")).toBeTruthy();
    expect(screen.getByText(/Solar installation/)).toBeTruthy();
    expect(screen.queryByTestId("provider-save-feedback-skills")).toBeNull();

    await user.click(screen.getByRole("checkbox", { name: "Chitungwiza" }));
    await user.click(screen.getByRole("button", { name: "Save coverage areas" }));
    expect(await screen.findByText("Coverage could not be saved. Try again.")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Chitungwiza" }).checked).toBe(true);
    expect(screen.queryByTestId("provider-save-feedback-areas")).toBeNull();
  });

  it("prevents duplicate profile, skills, and coverage saves while requests are pending", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "66666666-6666-4666-8666-666666666666",
      providerTypeCode: "individual",
      identity: { name: "Saved Provider" },
      introduction: "",
      availability: "",
      generalLocationId: 3,
      generalLocationSlug: "harare",
      privatePhone: "",
      privateEmail: "",
      publicPhone: "",
      publicWhatsApp: "",
      publicContactOptIn: false,
      status: "draft",
      skills: [],
      qualifications: [],
      deliveryModes: [],
      serviceAreaDetails: [{ slug: "harare", name: "Harare", coverageType: "primary" }],
    };
    let resolveProfile;
    let resolveSkills;
    let resolveAreas;
    const profileRequest = new Promise((resolve) => { resolveProfile = resolve; });
    const skillsRequest = new Promise((resolve) => { resolveSkills = resolve; });
    const areasRequest = new Promise((resolve) => { resolveAreas = resolve; });
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    const saveProfile = vi.spyOn(workersApi, "updateMyProvider").mockReturnValue(profileRequest);
    const saveSkills = vi.spyOn(workersApi, "replaceMySkills").mockReturnValue(skillsRequest);
    const saveAreas = vi.spyOn(workersApi, "replaceMyServiceAreas").mockReturnValue(areasRequest);

    render(
      <ProviderDashboard
        account={{ publicId: "acct-save-locks" }}
        locations={[
          { id: 3, slug: "harare", name: "Harare", locationType: "city" },
          { id: 4, slug: "chitungwiza", name: "Chitungwiza", locationType: "city" },
        ]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/Public display name/i).value).toBe("Saved Provider");
    });

    await user.click(screen.getByTestId("button-save-provider-profile"));
    expect(screen.getByTestId("button-save-provider-profile").disabled).toBe(true);
    await user.click(screen.getByTestId("button-save-provider-profile"));
    expect(saveProfile).toHaveBeenCalledOnce();
    resolveProfile(profile);
    await screen.findByTestId("provider-save-feedback-profile");

    await user.click(screen.getByRole("button", { name: "Save skills" }));
    expect(screen.getByRole("button", { name: "Saving skills…" }).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Saving skills…" }));
    expect(saveSkills).toHaveBeenCalledOnce();
    resolveSkills({ skills: [] });
    await screen.findByTestId("provider-save-feedback-skills");

    await user.click(screen.getByRole("checkbox", { name: "Chitungwiza" }));
    await user.click(screen.getByRole("button", { name: "Save coverage areas" }));
    expect(screen.getByRole("button", { name: "Saving service areas…" }).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Saving service areas…" }));
    expect(saveAreas).toHaveBeenCalledOnce();
    resolveAreas({
      serviceAreas: ["Harare", "Chitungwiza"],
      serviceAreaDetails: [
        { slug: "harare", name: "Harare", coverageType: "primary" },
        {
          slug: "chitungwiza",
          name: "Chitungwiza",
          coverageType: "serves",
        },
      ],
    });
    await screen.findByTestId("provider-save-feedback-areas");
  });

  it("keeps Stage 3D customer actions unavailable unless the server enables them", async () => {
    const user = userEvent.setup();
    render(<WorkersApp />);

    expect(screen.queryByTestId("button-open-service-request")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Select$/i })).toBeNull();

    await user.click(screen.getByTestId("tab-workers-customer"));
    expect(screen.getByRole("heading", { name: "Sekayi Account" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Accept quote/i })).toBeNull();
  });
});

describe("Workers dispute screens", () => {
  it("submits a customer dispute for an eligible booking", async () => {
    const user = userEvent.setup();
    const booking = {
      id: "booking-1",
      requestTitle: "Repair a water pump",
      status: "confirmed",
      providerName: "Local Services",
      currencyCode: "USD",
      amount: 45,
      locationName: "Harare",
    };
    vi.spyOn(workersApi, "listMyServiceRequests").mockResolvedValue([]);
    vi.spyOn(workersApi, "listMyBookings").mockResolvedValue([booking]);
    vi.spyOn(workersApi, "listMyDisputes").mockResolvedValue({ disputes: [] });
    vi.spyOn(workersApi, "listNotifications").mockResolvedValue([]);
    const createDispute = vi.spyOn(workersApi, "createDispute").mockResolvedValue({
      id: "dispute-1",
      status: "awaiting_provider",
    });

    render(
      <CustomerDashboard
        account={{ publicId: "customer-account" }}
        onAccountReady={vi.fn()}
        onAccountCleared={vi.fn()}
        transactionsEnabled
      />,
    );

    await user.selectOptions(await screen.findByLabelText("Reason"), "poor_workmanship");
    await user.type(
      screen.getByLabelText("Describe the issue"),
      "The pump still leaks after the provider completed the repair.",
    );
    await user.click(screen.getByRole("button", { name: "Submit dispute" }));

    await waitFor(() => expect(createDispute).toHaveBeenCalledWith(
      "booking-1",
      expect.objectContaining({
        reasonCode: "poor_workmanship",
        description: "The pump still leaks after the provider completed the repair.",
      }),
    ));
    expect(await screen.findByText("Dispute submitted. The provider has been notified.")).toBeTruthy();
  });

  it("shows provider dispute history and sends a provider response", async () => {
    const user = userEvent.setup();
    const profile = {
      id: "provider-1",
      providerTypeCode: "individual",
      identity: { name: "Local Services" },
      generalLocationId: 1,
      generalLocationSlug: "harare",
      status: "published",
      skills: [],
      serviceAreaDetails: [],
    };
    const dispute = {
      id: "dispute-1",
      bookingId: "booking-1",
      requestTitle: "Repair a water pump",
      status: "awaiting_provider",
      reasonCode: "poor_workmanship",
    };
    const detail = {
      id: "dispute-1",
      status: "awaiting_provider",
      description: "The pump still leaks.",
      entries: [],
    };
    vi.spyOn(workersApi, "getMyProvider").mockResolvedValue(profile);
    vi.spyOn(workersApi, "listMyProviderRequests").mockResolvedValue([]);
    vi.spyOn(workersApi, "listMyProviderBookings").mockResolvedValue([]);
    vi.spyOn(workersApi, "listMyDisputes").mockResolvedValue({ disputes: [dispute] });
    vi.spyOn(workersApi, "getMyDispute").mockResolvedValue(detail);
    const sendDisputeMessage = vi.spyOn(workersApi, "sendDisputeMessage").mockResolvedValue({});

    render(
      <ProviderDashboard
        account={{ publicId: "provider-account" }}
        locations={[{ id: 1, slug: "harare", name: "Harare", locationType: "city" }]}
        onAccountReady={vi.fn()}
        onGoToCustomerTab={vi.fn()}
        transactionsEnabled
      />,
    );

    await user.click(await screen.findByRole("button", { name: "View case" }));
    await user.type(screen.getByLabelText("Your response"), "I will return and inspect the repair.");
    await user.click(screen.getByRole("button", { name: "Send response" }));

    await waitFor(() => expect(sendDisputeMessage).toHaveBeenCalledWith("dispute-1", {
      body: "I will return and inspect the repair.",
    }));
    expect(await screen.findByText("Your response was added to the dispute.")).toBeTruthy();
  });
});

describe("Sekayi Jobs screens", () => {
  it("renders only the Coming Soon notice inside Workers", async () => {
    const user = userEvent.setup();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<WorkersApp />);
    await user.click(screen.getByTestId("tab-workers-jobs"));
    expect(screen.getByTestId("sekayi-jobs-coming-soon")).toBeTruthy();
    expect(screen.queryByTestId("section-sekayi-jobs")).toBeNull();
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("/api/jobs/"))).toHaveLength(0);
  });
});
