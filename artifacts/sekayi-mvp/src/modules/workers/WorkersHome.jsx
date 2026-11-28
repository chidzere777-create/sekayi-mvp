import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Armchair,
  Brush,
  Hammer,
  Laptop,
  MapPin,
  Moon,
  Paintbrush,
  Scissors,
  Search,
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
import { getMarketHref } from "../../appRouting.js";
import { SERVICE_CATEGORIES } from "./serviceCategories.js";
import { PROVIDERS, PROFILE_PREVIEW, providerMatches } from "./providerData.js";
import ProviderCard from "./ProviderCard.jsx";
import ProviderProfile from "./ProviderProfile.jsx";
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

export default function WorkersHome({ theme, onThemeChange }) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const marketHref = getMarketHref(basePath);
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [location, setLocation] = useState("Harare");
  const [profile, setProfile] = useState(null);

  const visibleProviders = useMemo(
    () =>
      PROVIDERS.filter((provider) =>
        providerMatches(provider, {
          search: activeSearch,
          categoryId: selectedCategory,
          location,
        }),
      ),
    [activeSearch, selectedCategory, location],
  );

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

  return (
    <div className="workers-app">
      <header className="workers-header">
        <span className="workers-header-balance" aria-hidden="true" />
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
        <div className="workers-header-actions">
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
      </header>

      <main className="workers-main">
        {profile ? (
          <ProviderProfile
            provider={profile.provider}
            preview={profile.preview}
            onBack={() => setProfile(null)}
          />
        ) : (
          <>
            <section
              className="workers-service-hero"
              aria-labelledby="workers-title"
            >
              <div className="workers-service-hero-copy">
                <p className="workers-eyebrow">
                  SekayiWorkers · Services marketplace
                </p>
                <h1 id="workers-title">Find local services in Harare</h1>
                <p className="workers-positioning">
                  Work • Skills • Opportunities
                </p>
                <p className="workers-intro">
                  Explore skilled trades and everyday services from one familiar
                  Sekayi home.
                </p>
                <a className="workers-market-return" href={marketHref}>
                  <ArrowLeft size={15} aria-hidden="true" />
                  Return to SekayiMarket
                </a>
              </div>

              <div className="workers-discovery-panel">
                <form
                  className="workers-search-form"
                  role="search"
                  onSubmit={handleSearch}
                >
                  <label
                    className="workers-field-label"
                    htmlFor="workers-provider-search"
                  >
                    Search providers or services
                  </label>
                  <div className="workers-search-control">
                    <Search size={19} aria-hidden="true" />
                    <input
                      id="workers-provider-search"
                      data-testid="input-provider-search"
                      type="search"
                      value={searchInput}
                      onChange={(event) => setSearchInput(event.target.value)}
                      placeholder="Try a provider or service"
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
                    </select>
                  </span>
                  <span className="workers-location-hint">
                    Initial services launch location
                  </span>
                </label>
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
                    Choose a service category
                  </h2>
                </div>
                <span className="workers-category-count">
                  {SERVICE_CATEGORIES.length} approved categories
                </span>
              </div>

              <div
                className="workers-category-scroller"
                role="group"
                aria-label="Approved service categories"
              >
                {SERVICE_CATEGORIES.map((category) => {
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
                Scroll to explore all 12 approved categories.
              </p>
            </section>

            <section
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
              {visibleProviders.length ? (
                <div className="workers-provider-grid">
                  {visibleProviders.map((provider) => (
                    <ProviderCard
                      key={provider.id}
                      provider={provider}
                      onViewProfile={(selected) =>
                        setProfile({ provider: selected, preview: false })
                      }
                    />
                  ))}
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
                  onClick={() =>
                    setProfile({ provider: PROFILE_PREVIEW, preview: true })
                  }
                >
                  Preview profile layout
                </button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
