import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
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
  ShoppingBag,
} from "lucide-react";
import { getMarketHref } from "../../appRouting.js";
import { SERVICE_CATEGORIES } from "./serviceCategories.js";
import { PROVIDERS, PROFILE_PREVIEW } from "./providerData.js";
import { workersApi } from "./workersApi.js";
import ProviderCard from "./ProviderCard.jsx";
import ProviderProfile from "./ProviderProfile.jsx";
import WorkersAccountBar from "./WorkersAccountBar.jsx";
import CustomerDashboard from "./CustomerDashboard.jsx";
import WorkersDrawer from "./WorkersDrawer.jsx";
import ProviderDashboard from "./ProviderDashboard.jsx";
import SekayiJobs from "./SekayiJobs.jsx";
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

export default function WorkersHome({ theme, onThemeChange }) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const marketHref = getMarketHref(basePath);
  const [activeTab, setActiveTab] = useState("discover");
  const [activeCustomerSection, setActiveCustomerSection] = useState("account");
  const [customerDestination, setCustomerDestination] = useState("home");
  const [customerNavRequest, setCustomerNavRequest] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerTriggerRef = useRef(null);
  const marketFabRef = useRef(null);
  const heroRef = useRef(null);
  const directoryRef = useRef(null);
  const [searchInput, setSearchInput] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef(null);
  const [activeSearch, setActiveSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [location, setLocation] = useState("Harare");
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const profileRequestId = useRef(0);
  const [directoryRefreshKey, setDirectoryRefreshKey] = useState(0);

  // Live API-backed state (honestly starts empty without fabricated records)
  const [liveProviders, setLiveProviders] = useState(PROVIDERS);
  const [locations, setLocations] = useState([]);
  const [account, setAccount] = useState(null);
  const [latestRecoveryCode, setLatestRecoveryCode] = useState("");
  const [transactionsEnabled, setTransactionsEnabled] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedProviders, setSelectedProviders] = useState([]);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [marketFabOccluded, setMarketFabOccluded] = useState(false);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    function updateMarketFabVisibility() {
      const fab = marketFabRef.current;
      if (!fab || window.innerWidth > 700) {
        setMarketFabOccluded(false);
        return;
      }

      const fabRect = fab.getBoundingClientRect();
      const blockers = document.querySelectorAll(
        ".workers-main button, .workers-main a, .workers-main input, .workers-main select, .workers-main textarea, .workers-main form, .workers-main [role='button']",
      );
      const overlapsControl = Array.from(blockers).some((element) => {
        const rect = element.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          rect.left < fabRect.right &&
          rect.right > fabRect.left &&
          rect.top < fabRect.bottom &&
          rect.bottom > fabRect.top
        );
      });
      setMarketFabOccluded(overlapsControl);
    }

    updateMarketFabVisibility();
    window.addEventListener("scroll", updateMarketFabVisibility, true);
    window.addEventListener("resize", updateMarketFabVisibility);
    return () => {
      window.removeEventListener("scroll", updateMarketFabVisibility, true);
      window.removeEventListener("resize", updateMarketFabVisibility);
    };
  }, [activeTab, profile, activeSearch, selectedCategory, location, liveProviders.length]);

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
    workersApi
      .listProviders(
        {
          search: activeSearch || undefined,
          categoryId: selectedCategory || undefined,
          location: location || undefined,
          limit: 50,
          offset: 0,
        },
        controller.signal,
      )
      .then((page) => {
        if (Array.isArray(page?.items)) {
          setLiveProviders(page.items);
        }
      })
      .catch(() => {
        // Keep honest empty state if API is unavailable in offline unit tests.
      });
    return () => controller.abort();
  }, [activeSearch, selectedCategory, location, directoryRefreshKey]);

  const visibleProviders = liveProviders;

  function closeProviderProfile() {
    profileRequestId.current += 1;
    setProfile(null);
    setProfileLoading(false);
    setProfileError("");
  }

  async function openProviderProfile(selected) {
    const requestId = ++profileRequestId.current;
    setProfile(null);
    setProfileError("");
    setProfileLoading(true);
    try {
      const currentProfile = await workersApi.getProvider(selected.id);
      if (requestId === profileRequestId.current) {
        setProfile({ provider: currentProfile, preview: false });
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

  function openProfilePreview() {
    profileRequestId.current += 1;
    setProfileError("");
    setProfileLoading(false);
    setProfile({ provider: PROFILE_PREVIEW, preview: true });
  }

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

  const selectedCategoryName = SERVICE_CATEGORIES.find(
    (category) => category.id === selectedCategory,
  )?.name;

  function handleSearch(event) {
    event.preventDefault();
    setActiveSearch(searchInput.trim());
  }

  function resetFilters() {
    setSearchInput("");
    setActiveSearch("");
    setSelectedCategory(null);
    setLocation("Harare");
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

  const cityOptions = locations.filter((loc) => loc.locationType === "city");

  return (
    <div className="workers-app" data-active-tab={activeTab}>
      <header className="workers-header">
        <a
          className="workers-brand"
          href={marketHref}
          aria-label="SekayiMarket home"
        >
          <img
            className="workers-bear"
            src={`${import.meta.env.BASE_URL}sekayi-logo.png`}
            alt="Sekayi"
          />
          <span className="workers-tagline">Simple • Local • Trusted</span>
        </a>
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
          <a
            className="workers-icon-button"
            href={marketHref}
            aria-label="Return to SekayiMarket"
            title="Return to SekayiMarket"
          >
            <ArrowLeft size={20} aria-hidden="true" />
          </a>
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
                  onChange={(event) => setLocation(event.target.value)}
                >
                  <option value="">Any location</option>
                  <option value="Harare">Harare, Zimbabwe</option>
                  {cityOptions
                    .filter((city) => city.name !== "Harare")
                    .map((city) => (
                      <option key={city.slug} value={city.name}>
                        {city.name}, Zimbabwe
                      </option>
                    ))}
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
          <SekayiJobs
            locations={locations}
            onBrowseServices={() => navigateToTab("discover")}
          />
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
            preview={profile.preview}
            onBack={closeProviderProfile}
            onRequestService={
              profile.preview || !transactionsEnabled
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
                    {SERVICE_CATEGORIES.length} approved categories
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
                  ? SERVICE_CATEGORIES
                  : SERVICE_CATEGORIES.slice(0, 6)
                ).map((category) => {
                  const Icon = CATEGORY_ICONS[category.id];
                  const isSelected = selectedCategory === category.id;

                  return (
                    <button
                      className={`workers-category-card${isSelected ? " is-selected" : ""}`}
                      key={category.id}
                      type="button"
                      data-testid={`button-category-${category.id}`}
                      aria-pressed={isSelected}
                      onClick={() =>
                        setSelectedCategory(isSelected ? null : category.id)
                      }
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
                    Provider directory · {location || "Any location"}
                  </p>
                  <h2 id="workers-directory-title">
                    {selectedCategoryName
                      ? `${selectedCategoryName} providers`
                      : "Service providers"}
                  </h2>
                </div>
                <div className="workers-directory-heading-actions">
                  <span className="workers-directory-status">
                    {visibleProviders.length} listings
                  </span>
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
                Browse local skills and service coverage. Listings will appear
                as providers join SekayiWorkers.
              </p>
              {activeSearch && (
                <p className="workers-active-filter" aria-live="polite">
                  Search: “{activeSearch}”
                </p>
              )}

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

              {visibleProviders.length ? (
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
                    <p className="workers-section-kicker">
                      Directory opening soon
                    </p>
                    <h3>No provider listings yet</h3>
                    <p>
                      There are no provider records to show
                      {selectedCategoryName
                        ? ` for ${selectedCategoryName}`
                        : ""}{" "}
                      {location ? `in ${location}` : "for any location"}. No
                      names, ratings, reviews, prices or availability are being
                      inferred.
                    </p>
                    {(activeSearch ||
                      selectedCategory ||
                      location !== "Harare") && (
                      <p className="workers-empty-selection">
                        Try a different search or clear filters to browse the
                        directory.
                      </p>
                    )}
                  </div>
                </div>
              )}
              <div className="workers-profile-preview-prompt">
                <div>
                  <p className="workers-section-kicker">Profile design</p>
                  <h3>See what a provider profile can hold</h3>
                  <p>
                    Inspect a generic layout. No provider account or profile is
                    represented.
                  </p>
                </div>
                <button
                  className="workers-profile-link"
                  data-testid="button-preview-provider-profile"
                  type="button"
                  onClick={openProfilePreview}
                >
                  Preview profile layout
                </button>
              </div>
            </section>
          </>
        )}
      </main>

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
      <a
        ref={marketFabRef}
        className="workers-market-fab"
        href={marketHref}
        aria-label="Go to Sekayi Market"
        title="Sekayi Market"
        data-occluded={marketFabOccluded ? "true" : undefined}
        data-testid="link-sekayi-market-shortcut"
      >
        <ShoppingBag size={17} strokeWidth={2.1} aria-hidden="true" />
        <span>Sekayi Market</span>
      </a>
    </div>
  );
}
