import './SekayiHome.css'
import { getHomeHref, getJobsHref, getMarketHref, getWorkersHref } from '../../appRouting.js'

const destinations = (basePath) => [
  {
    name: 'SekayiMarket',
    description: 'Discover products from local Zimbabwean sellers.',
    href: getMarketHref(basePath),
    className: 'market',
    number: '01',
    action: 'Explore the market',
    mark: (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path d="M8 19h32l-3 22H11L8 19Z" />
        <path d="M16 20v-5a8 8 0 0 1 16 0v5M17 28c2 2 4 2 7 0s5-2 7 0" />
      </svg>
    ),
  },
  {
    name: 'SekayiWorkers',
    description: 'Find local service providers and professionals.',
    href: getWorkersHref(basePath),
    className: 'workers',
    number: '02',
    action: 'Meet local talent',
    mark: (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="16" r="8" />
        <path d="M9 41c1-9 6-14 15-14s14 5 15 14M10 12l3-3m25 3-3-3" />
      </svg>
    ),
  },
  {
    name: 'SekayiJobs',
    description: 'Discover employment opportunities and careers.',
    href: getJobsHref(basePath),
    className: 'jobs',
    number: '03',
    action: 'See opportunities',
    mark: (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <rect x="7" y="15" width="34" height="25" rx="3" />
        <path d="M17 15v-4a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v4M7 24h34M20 24v4h8v-4" />
      </svg>
    ),
  },
]

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.5 12h14m-6-6 6 6-6 6" />
    </svg>
  )
}

export default function SekayiHome() {
  const basePath = import.meta.env.BASE_URL

  return (
    <main className="sekayi-home">
      <header className="sekayi-header">
        <a className="sekayi-brand" href={getHomeHref(basePath)} aria-label="Sekayi home" data-testid="link-sekayi-home">
          <img src={`${basePath}sekayi-logo.png`} alt="Sekayi" />
        </a>
        <span className="sekayi-header-note">Made for everyday Zimbabwe</span>
      </header>

      <section className="sekayi-hero" aria-labelledby="sekayi-heading">
        <div className="sekayi-hero-copy">
          <p className="sekayi-eyebrow"><span /> A little closer to home</p>
          <h1 id="sekayi-heading">Good things<br />grow <em>locally.</em></h1>
          <p className="sekayi-intro">
            Find the people, products and possibilities that make our communities thrive.
          </p>
          <p className="sekayi-tagline">Simple <i>•</i> Local <i>•</i> Trusted</p>
          <a className="sekayi-start-link" href="#find-your-way" data-testid="link-find-your-way">
            Find your way around <span><ArrowIcon /></span>
          </a>
        </div>
        <div className="sekayi-hero-art" aria-label="Sekayi's friendly bear mascot" role="img">
          <div className="sekayi-art-sun" />
          <div className="sekayi-art-ring sekayi-art-ring-one" />
          <div className="sekayi-art-ring sekayi-art-ring-two" />
          <div className="sekayi-art-caption"><span>From here,</span><br />for everyone.</div>
          <img src="/sekayi-waving-bear.webp" alt="" className="sekayi-bear" />
          <span className="sekayi-art-stamp">HELLO<br />NEIGHBOUR</span>
        </div>
        <div className="sekayi-hero-foot">
          <span>Rooted in Zimbabwe</span>
          <span className="sekayi-foot-rule" />
          <span>Open to everyone</span>
        </div>
      </section>

      <section className="sekayi-destinations" id="find-your-way" aria-labelledby="sekayi-destinations-title">
        <div className="sekayi-section-heading">
          <div>
            <p className="sekayi-eyebrow"><span /> One home, many ways in</p>
            <h2 id="sekayi-destinations-title">Where would you<br className="sekayi-mobile-break" /> like to begin?</h2>
          </div>
          <p className="sekayi-section-aside">A good connection can start<br />with one small discovery.</p>
        </div>

        <div className="sekayi-destination-list">
          {destinations(basePath).map((destination) => (
            <a
              className={`sekayi-destination ${destination.className}`}
              href={destination.href}
              key={destination.name}
              data-testid={`link-${destination.className}`}
            >
              <span className="sekayi-destination-number">{destination.number}</span>
              <span className="sekayi-destination-mark">{destination.mark}</span>
              <span className="sekayi-destination-copy">
                <span className="sekayi-destination-name">{destination.name}</span>
                <span className="sekayi-destination-description">{destination.description}</span>
              </span>
              <span className="sekayi-destination-action">{destination.action}<ArrowIcon /></span>
            </a>
          ))}
        </div>
      </section>

      <section className="sekayi-note" aria-label="A note from Sekayi">
        <span className="sekayi-note-mark" aria-hidden="true">S</span>
        <p>There’s talent on your street, good work in your neighbourhood, and opportunity all around. <strong>Let’s make it easier to find.</strong></p>
        <span className="sekayi-note-signoff">Your community, connected.</span>
      </section>

      <footer className="sekayi-footer">
        <a className="sekayi-footer-brand" href={getHomeHref(basePath)} data-testid="link-footer-home">Sekayi</a>
        <span>Simple <i>•</i> Local <i>•</i> Trusted</span>
        <span>Zimbabwe, together.</span>
      </footer>
    </main>
  )
}

export function SekayiRouteNotice({ kind, basePath = '' }) {
  const reservedJobs = kind === 'jobs-reserved'
  const assetBase = basePath ? `${basePath}/` : '/'

  return (
    <main className="sekayi-home sekayi-route-notice">
      <header className="sekayi-header">
        <a className="sekayi-brand" href={getHomeHref(basePath)} aria-label="Sekayi home" data-testid="link-sekayi-home">
          <img src={`${assetBase}sekayi-logo.png`} alt="Sekayi" />
        </a>
        <span className="sekayi-header-note">Simple • Local • Trusted</span>
      </header>
      <section className="sekayi-notice-content" aria-labelledby="sekayi-route-title">
        <p className="sekayi-eyebrow"><span /> SEKAYI</p>
        <h1 id="sekayi-route-title">
          {reservedJobs ? 'SekayiJobs is not a separate destination yet.' : 'We could not find that page.'}
        </h1>
        <p>
          {reservedJobs
            ? 'SekayiJobs is currently available inside SekayiWorkers. Its independent entry point is reserved for a future release.'
            : 'Choose a Sekayi destination or return to the homepage.'}
        </p>
        <div className="sekayi-notice-actions">
          {reservedJobs && <a className="sekayi-notice-link" href={getWorkersHref(basePath)} data-testid="link-notice-workers">Go to SekayiWorkers</a>}
          <a className="sekayi-notice-link secondary" href={getHomeHref(basePath)} data-testid="link-notice-home">Sekayi homepage</a>
        </div>
      </section>
      <footer className="sekayi-footer">
        <a className="sekayi-footer-brand" href={getHomeHref(basePath)} data-testid="link-footer-home">Sekayi</a>
        <span>Simple <i>•</i> Local <i>•</i> Trusted</span>
        <span>Zimbabwe, together.</span>
      </footer>
    </main>
  )
}
