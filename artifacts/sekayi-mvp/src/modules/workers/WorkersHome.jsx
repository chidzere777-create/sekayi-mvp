import { useMemo, useState } from 'react'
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
} from 'lucide-react'
import { getMarketHref } from '../../appRouting.js'
import { SERVICE_CATEGORIES } from './serviceCategories.js'
import './workers.css'

const CATEGORY_ICONS = {
  'building-construction': Hammer,
  'electrical-solar': Zap,
  'plumbing-water-systems': Droplets,
  'carpentry-furniture': Armchair,
  'painting-tiling-finishing': Paintbrush,
  'automotive-mechanical-services': Wrench,
  'cleaning-domestic-services': Brush,
  'gardening-landscaping-outdoor-services': Trees,
  'beauty-personal-care': Scissors,
  'events-catering-services': Utensils,
  'technology-digital-services': Laptop,
  'transport-moving-services': Truck,
}

export default function WorkersHome({ theme, onThemeChange }) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
  const marketHref = getMarketHref(basePath)
  const [searchInput, setSearchInput] = useState('')
  const [activeSearch, setActiveSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [location, setLocation] = useState('Harare')

  const visibleCategories = useMemo(() => {
    const normalizedSearch = activeSearch.trim().toLocaleLowerCase()
    if (!normalizedSearch) return SERVICE_CATEGORIES
    return SERVICE_CATEGORIES.filter((category) =>
      category.name.toLocaleLowerCase().includes(normalizedSearch),
    )
  }, [activeSearch])

  const selectedCategoryName = SERVICE_CATEGORIES.find(
    (category) => category.id === selectedCategory,
  )?.name

  function handleSearch(event) {
    event.preventDefault()
    setActiveSearch(searchInput.trim())
    setSelectedCategory(null)
  }

  function clearSearch() {
    setSearchInput('')
    setActiveSearch('')
  }

  return (
    <div className="workers-app">
      <header className="workers-header">
        <span className="workers-header-balance" aria-hidden="true" />
        <a className="workers-brand" href={marketHref} aria-label="SekayiMarket home">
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
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            onClick={() => onThemeChange((current) => (current === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={20} aria-hidden="true" /> : <Moon size={20} aria-hidden="true" />}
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
        <section className="workers-service-hero" aria-labelledby="workers-title">
          <div className="workers-service-hero-copy">
            <p className="workers-eyebrow">SekayiWorkers · Services marketplace</p>
            <h1 id="workers-title">Find local services in Harare</h1>
            <p className="workers-positioning">Work • Skills • Opportunities</p>
            <p className="workers-intro">
              Explore skilled trades and everyday services from one familiar Sekayi home.
            </p>
            <a className="workers-market-return" href={marketHref}>
              <ArrowLeft size={15} aria-hidden="true" />
              Return to SekayiMarket
            </a>
          </div>

          <div className="workers-discovery-panel">
            <form className="workers-search-form" role="search" onSubmit={handleSearch}>
              <label className="workers-field-label" htmlFor="workers-category-search">
                Search service categories
              </label>
              <div className="workers-search-control">
                <Search size={19} aria-hidden="true" />
                <input
                  id="workers-category-search"
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Try a service category"
                  autoComplete="off"
                />
                {searchInput && (
                  <button
                    className="workers-clear-search"
                    type="button"
                    onClick={clearSearch}
                    aria-label="Clear service category search"
                  >
                    Clear
                  </button>
                )}
                <button className="workers-search-button" type="submit">
                  Search
                </button>
              </div>
            </form>

            <label className="workers-location-field" htmlFor="workers-location">
              <span className="workers-field-label">Service area</span>
              <span className="workers-location-control">
                <MapPin size={19} aria-hidden="true" />
                <select
                  id="workers-location"
                  aria-label="Service area"
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                >
                  <option value="Harare">Harare, Zimbabwe</option>
                </select>
              </span>
              <span className="workers-location-hint">Initial services launch location</span>
            </label>
          </div>
        </section>

        <section className="workers-section workers-category-section" aria-labelledby="workers-categories-title">
          <div className="workers-section-heading">
            <div>
              <p className="workers-section-kicker">Explore services</p>
              <h2 id="workers-categories-title">Service categories</h2>
            </div>
            <span className="workers-category-count">
              {visibleCategories.length} {visibleCategories.length === 1 ? 'category' : 'categories'}
            </span>
          </div>

          {activeSearch && (
            <div className="workers-search-summary" aria-live="polite">
              <span>Category matches for “{activeSearch}”</span>
              <button type="button" onClick={clearSearch}>Show all categories</button>
            </div>
          )}

          {visibleCategories.length > 0 ? (
            <div
              className="workers-category-scroller"
              role="group"
              aria-label="Approved service categories"
            >
              {visibleCategories.map((category) => {
                const Icon = CATEGORY_ICONS[category.id]
                const isSelected = selectedCategory === category.id

                return (
                  <button
                    className={`workers-category-card${isSelected ? ' is-selected' : ''}`}
                    key={category.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedCategory(isSelected ? null : category.id)}
                  >
                    <span className="workers-category-icon">
                      <Icon size={23} strokeWidth={1.8} aria-hidden="true" />
                    </span>
                    <span className="workers-category-name">{category.name}</span>
                    <span className="workers-category-action">
                      {isSelected ? 'Selected' : 'Select category'}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="workers-no-category-results" role="status">
              <p>No approved service category matches “{activeSearch}”.</p>
              <button type="button" onClick={clearSearch}>Clear search</button>
            </div>
          )}
          <p className="workers-scroll-hint">Scroll to explore all 12 approved categories.</p>
        </section>

        <section className="workers-section workers-directory" aria-labelledby="workers-directory-title">
          <div className="workers-section-heading">
            <div>
              <p className="workers-section-kicker">Services in {location}</p>
              <h2 id="workers-directory-title">
                {selectedCategoryName || 'Service providers'}
              </h2>
            </div>
            <span className="workers-directory-status">Preview directory</span>
          </div>

          <div className="workers-empty-state" role="status">
            <span className="workers-empty-icon">
              <UsersRound size={25} aria-hidden="true" />
            </span>
            <div>
              <h3>Provider listings aren’t connected yet</h3>
              <p>
                This preview has no live provider records, so it does not show provider names,
                ratings, reviews or availability.
              </p>
              {selectedCategoryName && (
                <p className="workers-empty-selection">
                  The directory is ready to show {selectedCategoryName} providers in {location}
                  {' '}when real listings are available.
                </p>
              )}
            </div>
          </div>

          <p className="workers-profile-note">
            Provider profiles are planned to support multiple skills and service areas.
          </p>
        </section>
      </main>
    </div>
  )
}
