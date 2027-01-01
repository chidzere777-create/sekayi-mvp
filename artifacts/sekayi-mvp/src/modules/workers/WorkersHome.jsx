import { useEffect, useMemo, useRef, useState } from "react";
import {
  Armchair,
  Brush,
  Hammer,
  Laptop,
  MapPin,
  Menu,
  Moon,
  Paintbrush,
  Scissors,
  Search,
  Send,
  Sun,
  Truck,
  Trees,
  UsersRound,
  Utensils,
  Wrench,
  Zap,
  Droplets,
  RotateCcw,
} from "lucide-react";
import ServiceSwitcher from "../../components/ServiceSwitcher.jsx";
import { SERVICE_CATEGORIES } from "./serviceCategories.js";
import { PROVIDERS } from "./providerData.js";
import { workersApi } from "./workersApi.js";
import ProviderCard from "./ProviderCard.jsx";
import ProviderProfile from "./ProviderProfile.jsx";
import WorkersAccountBar from "./WorkersAccountBar.jsx";
import CustomerDashboard from "./CustomerDashboard.jsx";
import WorkersDrawer from "./WorkersDrawer.jsx";
import ProviderDashboard from "./ProviderDashboard.jsx";
import SekayiJobsComingSoon from "../../SekayiJobsComingSoon.jsx";
import ServiceRequestModal from "./ServiceRequestModal.jsx";
import WorkersBottomNav from "./WorkersBottomNav.jsx";
import "./workers.css";

const CATEGORY_ICONS = {
  "building-construction": Hammer,
  "electrical-solar": Zap,
  "plumbing-water-systems": Droplets,
  "carpentry-furniture": Armchair,
  "painting-tiling-finishing": Paintbrush,
  "automotive-mechanical-services": Wrench,
  "cleaning-domestic-services": Brush,
  "gardening-landscaping-outdoor-services": Trees,
  "beauty-personal-care": Scissors,
  "events-catering-services": Utensils,
  "technology-digital-services": Laptop,
  "transport-moving-services": Truck,
};

const MAX_SELECTED_PROVIDERS = 5;
const PROVIDER_PAGE_SIZE = 50;

function providerIdFromPathname(pathname, basePath) {
  const providerPathPrefix = `${basePath}/workers/providers/`;
  if (!pathname.startsWith(providerPathPrefix)) return null;

  const encodedId = pathname.slice(providerPathPrefix.length);
  if (!encodedId || encodedId.includes("/")) return null;
  try {
    return decodeURIComponent(encodedId);
  } catch {
    return encodedId;
  }
}

export default function WorkersHome({ theme, onThemeChange, initialTab = "discover" }) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const [activeTab, setActiveTab] = useState(initialTab);
  const [activeCustomerSection, setActiveCustomerSection] = useState("account");
  const [customerDestination, setCustomerDestination] = useState("home");
  const [customerNavRequest, setCustomerNavRequest] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerTriggerRef = useRef(null);
  const heroRef = useRef(null);
  const directoryRef = useRef(null);
  const [searchInput, setSearchInput] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const [activeSearch, setActiveSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState("");
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [location, setLocation] = useState("Harare");
  const [providerSort, setProviderSort] = useState("recent");
  const [providerOffset, setProviderOffset] = useState(0);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const profileRequestId = useRef(0);
  const [directoryRefreshKey, setDirectoryRefreshKey] = useState(0);

  // Live API-backed state (honestly starts empty without fabricated records)
  const [liveProviders, setLiveProviders] = useState(PROVIDERS);
  const [providerTotal, setProviderTotal] = useState(0);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [providersError, setProvidersError] = useState("");
  const [providerCategories, setProviderCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [locations, setLocations] = useState([]);
  const [account, setAccount] = useState(null);
  const [latestRecoveryCode, setLatestRecoveryCode] = useState("");
  const [transactionsEnabled, setTransactionsEnabled] = useState(false);
  const [workersAdminVisible, setWorkersAdminVisible] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedProviders, setSelectedProviders] = useState([]);
  const [requestModalOpen, setRequestModalOpen] = useState(false);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    let active = true;
    workersApi
      .listCategories()
      .then((rows) => {
        if (!active) return;
        if (!Array.isArray(rows)) {
          throw new Error("Service categories are unavailable.");
        }
        setProviderCategories(rows);
        setCategoriesError("");
        setCategoriesLoading(false);
        setSelectedCategory((current) =>
          current && !rows.some((category) => category.id === current)
            ? null
            : current,
        );
        setSelectedSubcategory("");
      })
      .catch((error) => {
        if (!active) return;
        setCategoriesError(
          error.message || "Service categories are unavailable.",
        );
        setCategoriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== "discover" || customerNavRequest === 0) return;
    const target = customerDestination === "workers" ? directoryRef.current : heroRef.current;
    if (typeof target?.scrollIntoView === "function") {
      const reduceMotion = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      });
    }
  }, [activeTab, customerDestination, customerNavRequest]);

  function closeWorkersDrawer() {
    setDrawerOpen(false);
    drawerTriggerRef.current?.focus();
  }

  // Load initial account session and Zimbabwe location hierarchy if backend is available
  useEffect(() => {
    let active = true;
    let checkId = 0;
    const verifyWorkersAdmin = () => {
      const currentCheckId = ++checkId;
      workersApi
        .checkAdminAccess()
        .then((result) => {
          if (active && currentCheckId === checkId) {
            setWorkersAdminVisible(result?.authorized === true);
          }
        })
        .catch(() => {
          if (active && currentCheckId === checkId) {
            setWorkersAdminVisible(false);
          }
        });
    };

    verifyWorkersAdmin();
    window.addEventListener("focus", verifyWorkersAdmin);
    window.addEventListener("pageshow", verifyWorkersAdmin);

    workersApi
      .getConfig()
      .then((config) => {
        if (active) setTransactionsEnabled(config?.transactionsEnabled === true);
      })
      .catch(() => {
        // Transactions remain disabled unless the server explicitly enables them.
      });

    workersApi
      .listLocations()
      .then((rows) => {
        if (active && Array.isArray(rows)) setLocations(rows);
      })
      .catch(() => {
        // Offline or unit-test environment: keep default Harare location.
      });

    workersApi
      .getAccountMe()
      .then((data) => {
        if (active && data?.account) {
          setAccount(data.account);
          return workersApi.listNotifications().then((notes) => {
            if (active && Array.isArray(notes)) {
              setUnreadCount(notes.filter((n) => !n.readAt).length);
            }
          });
        }
      })
      .catch(() => {
        // Guest visitor without an active Sekayi account session.
      });

    return () => {
      active = false;
      window.removeEventListener("focus", verifyWorkersAdmin);
      window.removeEventListener("pageshow", verifyWorkersAdmin);
    };
  }, []);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    function handleDrawerKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeWorkersDrawer();
      }
    }
    window.addEventListener("keydown", handleDrawerKeyDown);
    return () => window.removeEventListener("keydown", handleDrawerKeyDown);
  }, [drawerOpen]);

  // Query live published providers when filters change
  useEffect(() => {
    const controller = new AbortController();
    setProvidersLoading(true);
    setProvidersError("");
    workersApi
      .listProviders(
        {
          search: activeSearch || undefined,
          categoryId: selectedCategory || undefined,
          subcategoryId: selectedSubcategory || undefined,
          location: location || undefined,
          limit: PROVIDER_PAGE_SIZE,
          offset: providerOffset,
        },
        controller.signal,
      )
      .then((page) => {
        const items = Array.isArray(page?.items) ? page.items : [];
        if (!controller.signal.aborted) {
          const total = Number(page?.total);
          setLiveProviders(items);
          setProviderTotal(
            Number.isFinite(total) && total >= 0 ? total : items.length,
          );
          setProvidersLoading(false);
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLiveProviders([]);
        setProviderTotal(0);
        setProvidersError(
          error.message || "Unable to load providers. Please try again.",
        );
        setProvidersLoading(false);
      });
    return () => controller.abort();
  }, [
    activeSearch,
    selectedCategory,
    selectedSubcategory,
    location,
    providerOffset,
    directoryRefreshKey,
  ]);

  const visibleProviders = useMemo(() => {
    const sorted = [...liveProviders];
    if (providerSort === "name") {
      sorted.sort((a, b) =>
        (a.identity?.name || a.businessName || "").localeCompare(
          b.identity?.name || b.businessName || "",
          undefined,
          { sensitivity: "base", numeric: true },
        ),
      );
    } else if (providerSort === "experience") {
      sorted.sort((a, b) => {
        const first = Number.isFinite(a.experience) ? a.experience : -1;
        const second = Number.isFinite(b.experience) ? b.experience : -1;
        return second - first;
      });
    }
    return sorted;
  }, [liveProviders, providerSort]);

  function closeProviderProfile() {
    if (providerIdFromPathname(window.location.pathname, basePath)) {
      if (window.history.state?.sekayiProviderProfileFromDirectory) {
        window.history.back();
        return;
      }
      window.history.replaceState({}, "", `${basePath}/workers`);
    }
    profileRequestId.current += 1;
    setProfile(null);
    setProfileLoading(false);
    setProfileError("");
  }

  async function loadPublicProviderProfile(providerId) {
    const requestId = ++profileRequestId.current;
    setProfile(null);
    setProfileError("");
    setProfileLoading(true);
    try {
      const currentProfile = await workersApi.getProvider(providerId);
      if (requestId === profileRequestId.current) {
        setProfile({ provider: currentProfile });
      }
    } catch (error) {
      if (requestId === profileRequestId.current) {
        setProfileError(
          error.message || "Unable to load the latest provider profile.",
        );
      }
    } finally {
      if (requestId === profileRequestId.current) setProfileLoading(false);
    }
  }

  async function openProviderProfile(selected) {
    const providerPath = `${basePath}/workers/providers/${encodeURIComponent(selected.id)}`;
    if (window.location.pathname !== providerPath) {
      window.history.pushState(
        { ...(window.history.state || {}), sekayiProviderProfileFromDirectory: true },
        "",
        providerPath,
      );
    }
    await loadPublicProviderProfile(selected.id);
  }

  useEffect(() => {
    function syncProviderProfileWithUrl() {
      const providerId = providerIdFromPathname(window.location.pathname, basePath);
      if (providerId) {
        void loadPublicProviderProfile(providerId);
        return;
      }
      profileRequestId.current += 1;
      setProfile(null);
      setProfileLoading(false);
      setProfileError("");
    }

    syncProviderProfileWithUrl();
    window.addEventListener("popstate", syncProviderProfileWithUrl);
    return () => window.removeEventListener("popstate", syncProviderProfileWithUrl);
  }, []);

  function navigateToTab(tab, customerSection = "account") {
    setSearchOpen(false);
    setActiveTab(tab);
    if (tab === "customer") {
      setActiveCustomerSection(customerSection);
      setCustomerDestination("account");
    }
    if (tab === "jobs") setCustomerDestination("jobs");
    if (tab === "provider") setCustomerDestination("provider");
    if (tab === "discover") {
      setCustomerDestination("home");
      setCustomerNavRequest((current) => current + 1);
      setDirectoryRefreshKey((current) => current + 1);
    }
    closeProviderProfile();
  }

  function navigateCustomer(destination) {
    setSearchOpen(false);
    if (destination === "home" || destination === "workers") {
      setActiveTab("discover");
      setCustomerDestination(destination);
      setCustomerNavRequest((current) => current + 1);
      if (destination === "workers") {
        setDirectoryRefreshKey((current) => current + 1);
      }
      closeProviderProfile();
      return;
    }
    if (destination === "jobs") {
      navigateToTab("jobs");
      setCustomerDestination("jobs");
      return;
    }
    navigateToTab("customer", "account");
  }

  const categoryOptions =
    categoriesLoading || categoriesError
      ? SERVICE_CATEGORIES
      : providerCategories;
  const selectedCategoryDetails = categoryOptions.find(
    (category) => category.id === selectedCategory,
  );
  const selectedCategoryName = selectedCategoryDetails?.name;
  const selectedSubcategories = Array.isArray(
    selectedCategoryDetails?.subcategories,
  )
    ? selectedCategoryDetails.subcategories
    : [];
  const selectedSubcategoryName = selectedSubcategories.find(
    (subcategory) => String(subcategory.id) === selectedSubcategory,
  )?.name;

  function handleSearch(event) {
    event.preventDefault();
    setProviderOffset(0);
    setActiveSearch(searchInput.trim());
  }

  function resetFilters() {
    setSearchInput("");
    setActiveSearch("");
    setSelectedCategory(null);
    setSelectedSubcategory("");
    setLocation("Harare");
    setProviderOffset(0);
  }

  function clearAllDiscoveryFilters() {
    setSearchInput("");
    setActiveSearch("");
    setSelectedCategory(null);
    setSelectedSubcategory("");
    setLocation("");
    setProviderOffset(0);
  }

  function toggleSelectProvider(provider) {
    setSelectedProviders((current) => {
      const exists = current.some((item) => item.id === provider.id);
      if (exists) return current.filter((item) => item.id !== provider.id);
      if (current.length >= MAX_SELECTED_PROVIDERS) return current;
      return [...current, provider];
    });
  }

  function handleAccountReady(payload) {
    if (payload?.account) setAccount(payload.account);
    if (payload?.recoveryCode) setLatestRecoveryCode(payload.recoveryCode);
  }

  function handleRecoveryCode(recoveryCode) {
    if (recoveryCode) setLatestRecoveryCode(recoveryCode);
  }

  function handleAccountCleared() {
    setAccount(null);
    setLatestRecoveryCode("");
    setUnreadCount(0);
  }

  const locationOptions = locations.filter(
    (loc) => loc.locationType === "city" || loc.locationType === "suburb",
  );
  const selectedLocation = locationOptions.find(
    (item) => item.name === location,
  );
  const selectedLocationParent = selectedLocation?.parentId
    ? locations.find((item) => item.id === selectedLocation.parentId)
    : null;
  const locationLabel = selectedLocation
    ? selectedLocation.locationType === "suburb" && selectedLocationParent
      ? `${selectedLocation.name}, ${selectedLocationParent.name}`
      : `${selectedLocation.name}, Zimbabwe`
    : location || "Any location";
  const pageNumber = Math.floor(providerOffset / PROVIDER_PAGE_SIZE) + 1;
  const pageCount = Math.max(
    1,
    Math.ceil(providerTotal / PROVIDER_PAGE_SIZE),
  );
  const resultsFrom = providerTotal > 0 ? providerOffset + 1 : 0;
  const resultsTo = Math.min(
    providerOffset + liveProviders.length,
    providerTotal,
  );

  return (
    <div className="workers-app" data-active-tab={activeTab}>
      <header className="workers-header">
        <div className="workers-brand">
          <img
            className="workers-bear"
            src={`${import.meta.env.BASE_URL}sekayi-logo.png`}
            alt="Sekayi"
          />
          <span className="workers-tagline">Simple • Local • Trusted</span>
        </div>
        <div className="workers-header-tools-left">
          <button
            type="button"
            className="workers-icon-button"
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            aria-pressed={theme === "dark"}
            onClick={() =>
              onThemeChange((current) =>
                current === "dark" ? "light" : "dark",
              )
            }
          >
            {theme === "dark" ? (
              <Sun size={20} aria-hidden="true" />
            ) : (
              <Moon size={20} aria-hidden="true" />
            )}
          </button>
        </div>
        <div className="workers-header-actions">
          {activeTab === "discover" && !profile && (
            <button
              type="button"
              className="workers-icon-button"
              aria-label={searchOpen ? "Close worker search" : "Search workers"}
              aria-expanded={searchOpen}
              aria-controls="workers-search-panel"
              data-testid="button-toggle-worker-search"
              onClick={() => setSearchOpen((open) => !open)}
            >
              <Search size={19} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            ref={drawerTriggerRef}
            className="workers-icon-button"
            aria-label={drawerOpen ? "Close menu" : "Open menu"}
            aria-expanded={drawerOpen}
            aria-controls="workers-side-drawer"
            data-testid="button-open-workers-drawer"
            onClick={() => setDrawerOpen((open) => !open)}
          >
            <Menu size={20} aria-hidden="true" />
          </button>
        </div>
      </header>

      {searchOpen && activeTab === "discover" && !profile && (
        <div className="workers-header-search-shell">
          <div
            id="workers-search-panel"
            className="workers-discovery-panel workers-header-search-panel"
            role="region"
            aria-label="Search workers"
          >
            <form
              className="workers-search-form"
              role="search"
              onSubmit={handleSearch}
            >
              <label
                className="workers-field-label"
                htmlFor="workers-provider-search"
              >
                Search workers or services
              </label>
              <div className="workers-search-control">
                <Search size={19} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  id="workers-provider-search"
                  data-testid="input-provider-search"
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search workers or services near you"
                  autoComplete="off"
                />
                {searchInput && (
                  <button
                    className="workers-clear-search"
                    data-testid="button-clear-provider-search"
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setActiveSearch("");
                      setProviderOffset(0);
                    }}
                    aria-label="Clear provider or service search"
                  >
                    Clear
                  </button>
                )}
                <button
                  className="workers-search-button"
                  data-testid="button-search-providers"
                  type="submit"
                >
                  Search
                </button>
              </div>
            </form>

            <label
              className="workers-location-field"
              htmlFor="workers-location"
            >
              <span className="workers-field-label">Service area</span>
              <span className="workers-location-control">
                <MapPin size={19} aria-hidden="true" />
                <select
                  id="workers-location"
                  data-testid="select-service-area"
                  aria-label="Service area"
                  value={location}
                  onChange={(event) => {
                    setLocation(event.target.value);
                    setProviderOffset(0);
                  }}
                >
                  <option value="">Any supported location</option>
                  <option value="Harare">Harare, Zimbabwe</option>
                  {locationOptions
                    .filter((item) => item.name !== "Harare")
                    .map((item) => {
                      const parent = item.parentId
                        ? locations.find((candidate) => candidate.id === item.parentId)
                        : null;
                      const label =
                        item.locationType === "suburb" && parent
                          ? `${item.name}, ${parent.name}`
                          : `${item.name}, Zimbabwe`;
                      return (
                        <option key={item.slug} value={item.name}>
                          {label}
                        </option>
                      );
                    })}
                </select>
              </span>
              <span className="workers-location-hint">
                Initial services launch location
              </span>
            </label>
          </div>
        </div>
      )}

      <main className="workers-main">
        <WorkersAccountBar
          activeTab={activeTab}
          onTabChange={(nextTab) => navigateToTab(nextTab)}
          account={account}
          unreadCount={unreadCount}
          transactionsEnabled={transactionsEnabled}
        />

        {activeTab === "jobs" ? (
          <SekayiJobsComingSoon embedded />
        ) : activeTab === "customer" ? (
          <CustomerDashboard
            account={account}
            latestRecoveryCode={latestRecoveryCode}
            onAccountReady={handleAccountReady}
            onAccountCleared={handleAccountCleared}
            transactionsEnabled={transactionsEnabled}
            activeSection={activeCustomerSection}
            onNotificationsChanged={(notes) =>
              setUnreadCount(notes.filter((n) => !n.readAt).length)
            }
          />
        ) : activeTab === "provider" ? (
          <ProviderDashboard
            account={account}
            locations={locations}
            transactionsEnabled={transactionsEnabled}
            latestRecoveryCode={latestRecoveryCode}
            onRecoveryCode={handleRecoveryCode}
            onAccountReady={handleAccountReady}
            onGoToCustomerTab={() => navigateToTab("customer")}
            onSkillsSaved={() =>
              setDirectoryRefreshKey((current) => current + 1)
            }
            onProviderProfileSaved={() =>
              setDirectoryRefreshKey((current) => current + 1)
            }
          />
        ) : profileLoading ? (
          <div className="workers-empty-state" role="status">
            Loading the latest provider profile…
          </div>
        ) : profileError ? (
          <div className="workers-error-banner" role="alert">
            <p>{profileError}</p>
            <button
              type="button"
              className="workers-profile-link"
              onClick={closeProviderProfile}
            >
              Back to directory
            </button>
          </div>
        ) : profile ? (
          <ProviderProfile
            provider={profile.provider}
            onBack={closeProviderProfile}
            onRequestService={
              !transactionsEnabled
                ? undefined
                : (selected) => {
                    setSelectedProviders([selected]);
                    setRequestModalOpen(true);
                  }
            }
          />
        ) : (
          <>
            <section
              ref={heroRef}
              className="workers-service-hero"
              aria-labelledby="workers-title"
            >
              <div className="workers-service-hero-copy">
                <h1 id="workers-title">SekayiWorkers</h1>
                <button
                  className="workers-register-provider"
                  data-testid="button-register-provider"
                  type="button"
                  onClick={() => navigateToTab("provider")}
                >
                  Register as a Provider
                </button>
                <p className="workers-provider-invitation">
                  Skilled professionals and businesses can join SekayiWorkers
                  and list their services.
                </p>
                <p className="workers-positioning">
                  Hire trusted workers across Zimbabwe • Harare, Bulawayo &amp;
                  more
                </p>
                <button
                  className="workers-find-workers"
                  data-testid="button-find-workers"
                  type="button"
                  onClick={() => navigateCustomer("workers")}
                >
                  <UsersRound size={18} aria-hidden="true" />
                  Find Workers
                </button>
              </div>

            </section>

            <section
              className="workers-section workers-category-section"
              aria-labelledby="workers-categories-title"
            >
              <div className="workers-section-heading">
                <div>
                  <p className="workers-section-kicker">Narrow your search</p>
                  <h2 id="workers-categories-title">
                    Explore service categories
                  </h2>
                </div>
                <div className="workers-category-heading-actions">
                  <span className="workers-category-count">
                    {categoryOptions.length} approved categories
                  </span>
                  <button
                    className="workers-category-toggle"
                    type="button"
                    data-testid="button-toggle-all-categories"
                    aria-expanded={categoriesExpanded}
                    aria-controls="workers-category-list"
                    onClick={() => setCategoriesExpanded((expanded) => !expanded)}
                  >
                    {categoriesExpanded ? "Show Less" : "View All"}
                  </button>
                </div>
              </div>

              <div
                id="workers-category-list"
                className="workers-category-scroller"
                role="group"
                aria-label="Approved service categories"
              >
                {(categoriesExpanded
                  ? categoryOptions
                  : categoryOptions.slice(0, 6)
                ).map((category) => {
                  const Icon = CATEGORY_ICONS[category.id] || Wrench;
                  const isSelected = selectedCategory === category.id;

                  return (
                    <button
                      className={`workers-category-card${isSelected ? " is-selected" : ""}`}
                      key={category.id}
                      type="button"
                      data-testid={`button-category-${category.id}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedCategory(isSelected ? null : category.id);
                        setSelectedSubcategory("");
                        setProviderOffset(0);
                      }}
                    >
                      <span className="workers-category-icon">
                        <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
                      </span>
                      <span className="workers-category-name">
                        {category.name}
                      </span>
                      <span className="workers-category-action">
                        {isSelected ? "Selected" : "Select category"}
                      </span>
                    </button>
                  );
                })}
              </div>
              {categoriesLoading && (
                <p className="workers-taxonomy-status" role="status">
                  Loading active categories and subcategories…
                </p>
              )}
              {categoriesError && (
                <p className="workers-taxonomy-status" role="status">
                  Live taxonomy is unavailable. The standard category list is
                  shown; search and service-area filters remain available.
                </p>
              )}
              {!categoriesLoading &&
                !categoriesError &&
                categoryOptions.length === 0 && (
                <p className="workers-taxonomy-status" role="status">
                  No active service categories are available. Search and
                  service-area filters remain available.
                </p>
              )}
              {selectedCategory && !categoriesLoading && !categoriesError && (
                <label className="workers-subcategory-field">
                  <span className="workers-field-label">Subcategory</span>
                  <select
                    aria-label="Subcategory"
                    data-testid="select-provider-subcategory"
                    value={selectedSubcategory}
                    disabled={selectedSubcategories.length === 0}
                    onChange={(event) => {
                      setSelectedSubcategory(event.target.value);
                      setProviderOffset(0);
                    }}
                  >
                    <option value="">All subcategories</option>
                    {selectedSubcategories.map((subcategory) => (
                      <option
                        key={subcategory.id}
                        value={String(subcategory.id)}
                      >
                        {subcategory.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p className="workers-scroll-hint">
                Choose a category to filter the provider directory.
              </p>
            </section>

            <section
              ref={directoryRef}
              className="workers-section workers-directory"
              aria-labelledby="workers-directory-title"
            >
              <div className="workers-section-heading">
                <div>
                  <p className="workers-section-kicker">
                    Provider directory · {locationLabel}
                  </p>
                  <h2 id="workers-directory-title">
                    {selectedCategoryName
                      ? `${selectedCategoryName} providers`
                      : "Service providers"}
                  </h2>
                </div>
                <div className="workers-directory-heading-actions">
                  <span className="workers-directory-status">
                    {providersLoading
                      ? "Loading…"
                      : providersError
                        ? "Unavailable"
                        : providerTotal === 1
                          ? "1 provider"
                          : `${providerTotal} providers`}
                  </span>
                  <label className="workers-sort-control">
                    <span>Sort</span>
                    <select
                      aria-label="Sort current page"
                      data-testid="select-provider-sort"
                      value={providerSort}
                      onChange={(event) => setProviderSort(event.target.value)}
                    >
                      <option value="recent">Recently updated</option>
                      <option value="name">Name, A–Z</option>
                      <option value="experience">Experience, most</option>
                    </select>
                  </label>
                  <button
                    className="workers-reset-button"
                    data-testid="button-reset-provider-filters"
                    type="button"
                    onClick={resetFilters}
                  >
                    <RotateCcw size={14} aria-hidden="true" /> Reset filters
                  </button>
                </div>
              </div>

              <p className="workers-directory-description">
                Find published providers by skill and service area.
              </p>
              {activeSearch && (
                <p className="workers-active-filter" aria-live="polite">
                  Search: “{activeSearch}”
                </p>
              )}
              {selectedSubcategoryName && (
                <p className="workers-active-filter" aria-live="polite">
                  Subcategory: “{selectedSubcategoryName}”
                </p>
              )}
              <p
                className="workers-result-range"
                data-testid="text-provider-result-range"
                aria-live="polite"
              >
                {providersError
                  ? "Provider count unavailable"
                  : providerTotal > 0
                  ? `Showing ${resultsFrom}–${resultsTo} of ${providerTotal} providers`
                  : providersLoading
                    ? "Loading provider results"
                    : "0 providers"}
              </p>

              {selectedProviders.length > 0 && (
                <div className="workers-selection-bar" role="status">
                  <span>
                    {selectedProviders.length} of {MAX_SELECTED_PROVIDERS} providers selected
                  </span>
                  <div className="workers-inline-actions">
                    <button
                      type="button"
                      className="workers-reset-button"
                      onClick={() => setSelectedProviders([])}
                    >
                      Clear selection
                    </button>
                    <button
                      type="button"
                      className="workers-search-button"
                      data-testid="button-open-service-request"
                      onClick={() => setRequestModalOpen(true)}
                    >
                      <Send size={14} aria-hidden="true" /> Request quotes
                    </button>
                  </div>
                </div>
              )}

              {providersError ? (
                <div className="workers-error-banner" role="alert">
                  <p>{providersError}</p>
                  <button
                    className="workers-reset-button"
                    data-testid="button-retry-provider-search"
                    type="button"
                    onClick={() =>
                      setDirectoryRefreshKey((current) => current + 1)
                    }
                  >
                    Retry
                  </button>
                </div>
              ) : providersLoading ? (
                <div className="workers-empty-state" role="status">
                  <span className="workers-empty-icon">
                    <UsersRound size={25} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="workers-section-kicker">Provider directory</p>
                    <h3>Loading providers</h3>
                    <p>Checking the latest public listings for these filters.</p>
                  </div>
                </div>
              ) : visibleProviders.length ? (
                <div className="workers-provider-grid">
                  {visibleProviders.map((provider) => {
                    const isSelected = selectedProviders.some(
                      (item) => item.id === provider.id,
                    );
                    return (
                      <ProviderCard
                        key={provider.id}
                        provider={provider}
                        selected={isSelected}
                        disableSelect={
                          selectedProviders.length >= MAX_SELECTED_PROVIDERS
                        }
                        onToggleSelect={transactionsEnabled ? toggleSelectProvider : undefined}
                        onViewProfile={openProviderProfile}
                      />
                    );
                  })}
                </div>
              ) : (
                <div
                  className="workers-empty-state"
                  role="status"
                  data-testid="status-provider-empty"
                >
                  <span className="workers-empty-icon">
                    <UsersRound size={25} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="workers-section-kicker">Provider directory</p>
                    <h3>
                      {activeSearch
                        ? "No providers match this search"
                        : selectedSubcategory
                          ? "No providers in this subcategory"
                          : selectedCategory
                          ? "No providers in this category"
                          : location
                            ? `No providers in ${location}`
                            : "No providers registered yet"}
                    </h3>
                    <p>
                      {activeSearch
                        ? "Try a broader name, skill, category, or location."
                        : selectedSubcategory
                          ? "Try another subcategory or clear filters."
                          : selectedCategory
                          ? "Try another category or service area, or clear filters."
                          : location
                            ? "Try another supported location or choose Any supported location."
                            : "Listings will appear here as providers publish their profiles."}
                    </p>
                    <p>
                      Only published provider listings are shown; no sample
                      workers, ratings, prices, or distances are inferred.
                    </p>
                    {(activeSearch ||
                      selectedCategory ||
                      selectedSubcategory ||
                      location) && (
                      <button
                        className="workers-reset-button"
                        data-testid="button-clear-provider-filters"
                        type="button"
                        onClick={clearAllDiscoveryFilters}
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                </div>
              )}
              {!providersError && !providersLoading && providerTotal > PROVIDER_PAGE_SIZE && (
                <nav className="workers-provider-pagination" aria-label="Provider result pages">
                  <button
                    className="workers-reset-button"
                    data-testid="button-provider-previous-page"
                    type="button"
                    disabled={providerOffset === 0}
                    onClick={() =>
                      setProviderOffset((current) =>
                        Math.max(0, current - PROVIDER_PAGE_SIZE),
                      )
                    }
                  >
                    Previous
                  </button>
                  <span>
                    Page {pageNumber} of {pageCount}. Sorting applies to this page.
                  </span>
                  <button
                    className="workers-reset-button"
                    data-testid="button-provider-next-page"
                    type="button"
                    disabled={providerOffset + PROVIDER_PAGE_SIZE >= providerTotal}
                    onClick={() =>
                      setProviderOffset((current) => current + PROVIDER_PAGE_SIZE)
                    }
                  >
                    Next
                  </button>
                </nav>
              )}
            </section>
          </>
        )}
      </main>

      <footer
        className="workers-about-footer"
        aria-labelledby="workers-about-title"
      >
        <div className="workers-about-footer-inner">
          <section className="workers-about-footer-intro">
            <div className="workers-about-footer-brand">
              <strong>SekayiWorkers</strong>
              <span>Work • Skills • Opportunities</span>
            </div>
            <h2 id="workers-about-title">About SekayiWorkers</h2>
            <p>
              SekayiWorkers is a Zimbabwean services and work-opportunities
              platform connecting customers with skilled service providers and
              helping professionals showcase their skills.
            </p>
            <p>
              Our mission is to make it easier for Zimbabweans to find services,
              discover skilled workers and access work opportunities.
            </p>
          </section>

          <div className="workers-about-footer-groups">
            <section>
              <h3>For Customers</h3>
              <p>Discover and contact skilled service providers.</p>
            </section>
            <section>
              <h3>For Service Providers</h3>
              <p>
                Showcase your skills, experience and services to potential
                customers.
              </p>
            </section>
            <section>
              <h3>For Job Seekers</h3>
              <p>
                Discover employment opportunities as the Jobs platform becomes
                available.
              </p>
            </section>
          </div>

          <section
            className="workers-about-footer-support"
            aria-labelledby="workers-customer-support-title"
          >
            <h3 id="workers-customer-support-title">Customer Support</h3>
            <a href="tel:+263779701742">+263 779 701 742</a>
            <a
              href="https://wa.me/263779701742"
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
            <a href="mailto:chidzere777@gmail.com">
              chidzere777@gmail.com
            </a>
          </section>

          <div className="workers-about-footer-bottom">
            <span>© 2026 Sekayi</span>
            <span>A Sekayi platform</span>
            {workersAdminVisible && (
              <a
                className="workers-about-footer-admin"
                href={`${basePath}/admin/workers-applications`}
                data-testid="link-workers-admin"
              >
                Admin
              </a>
            )}
          </div>
        </div>
      </footer>

      <WorkersDrawer
        open={drawerOpen}
        onClose={closeWorkersDrawer}
        activeTab={activeTab}
        activeSection={activeTab === "customer" ? activeCustomerSection : activeTab}
        account={account}
        transactionsEnabled={transactionsEnabled}
        theme={theme}
        onThemeChange={onThemeChange}
        onNavigate={(tab, section) => {
          navigateToTab(tab, section);
          setDrawerOpen(false);
          drawerTriggerRef.current?.focus();
        }}
      />

      {transactionsEnabled && requestModalOpen && selectedProviders.length > 0 && (
        <ServiceRequestModal
          selectedProviders={selectedProviders}
          locations={locations}
          defaultCategorySlug={selectedCategory}
          account={account}
          onAccountCreated={handleAccountReady}
          onSuccess={() => {
            setRequestModalOpen(false);
            setSelectedProviders([]);
            navigateToTab("customer", "requests");
          }}
          onClose={() => setRequestModalOpen(false)}
        />
      )}
      {activeTab !== "provider" && (
        <WorkersBottomNav
          activeDestination={customerDestination}
          onNavigate={navigateCustomer}
        />
      )}
      <ServiceSwitcher
        active={activeTab === "jobs" ? "jobs" : "workers"}
      />
    </div>
  );
}
