import { useEffect, useRef, useState } from 'react'
import { BriefcaseBusiness, ChevronRight, ShoppingCart, Wrench } from 'lucide-react'
import './SekayiHome.css'
import { getHomeHref, getJobsHref, getMarketHref, getWorkersHref } from '../../appRouting.js'

const services = (basePath) => [
  {
    name: 'Market',
    href: getMarketHref(basePath),
    className: 'market',
    image: `${basePath}sekayi-market-mascot.webp`,
    alt: 'Sekayi bear with a shopping trolley',
    Icon: ShoppingCart,
  },
  {
    name: 'Workers',
    href: getWorkersHref(basePath),
    className: 'workers',
    image: `${basePath}sekayi-workers-mascot.webp`,
    alt: 'Sekayi bear ready to help with tools',
    Icon: Wrench,
  },
  {
    name: 'Jobs',
    href: getJobsHref(basePath),
    className: 'jobs',
    image: `${basePath}sekayi-jobs-mascot.webp`,
    alt: 'Sekayi bear carrying a briefcase',
    Icon: BriefcaseBusiness,
  },
]

export default function SekayiHome({ navigate }) {
  const basePath = import.meta.env.BASE_URL
  const [selected, setSelected] = useState(null)
  const timerRef = useRef(null)
  const pendingHrefRef = useRef(null)

  useEffect(() => {
    const cancelPending = (event) => {
      if (event.key === 'Escape' && pendingHrefRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
        pendingHrefRef.current = null
        setSelected(null)
      }
    }
    window.addEventListener('keydown', cancelPending)
    return () => {
      window.removeEventListener('keydown', cancelPending)
      window.clearTimeout(timerRef.current)
    }
  }, [])

  const handleServiceClick = (event, href) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) return

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      event.preventDefault()
      if (navigate) navigate(href)
      else window.location.assign(href)
      return
    }

    event.preventDefault()
    window.clearTimeout(timerRef.current)
    pendingHrefRef.current = href
    setSelected(href)
    timerRef.current = window.setTimeout(() => {
      pendingHrefRef.current = null
      if (navigate) navigate(href)
      else window.location.assign(href)
    }, 1600)
  }

  return (
    <main className={`sekayi-home ${selected ? 'has-selection' : ''}`} data-testid="sekayi-welcome">
      <div className="sekayi-welcome-content">
        <a className="sekayi-brand" href={getHomeHref(basePath)} aria-label="Sekayi home" data-testid="link-sekayi-home">
          <img src={`${basePath}sekayi-logo.png`} alt="Sekayi" />
        </a>
        <h1 className="sekayi-welcome-heading" data-testid="text-welcome">Welcome</h1>

        <nav className="sekayi-service-grid" aria-label="Choose a Sekayi service">
          {services(basePath).map(({ name, href, className, image, alt, Icon }) => (
            <a
              className={`sekayi-service-card ${className}${selected === href ? ' is-selected' : ''}`}
              href={href}
              key={className}
              data-testid={`link-${className}`}
              aria-label={name}
              aria-busy={selected === href || undefined}
              onClick={(event) => handleServiceClick(event, href)}
            >
              <span className="sekayi-service-art">
                <img className="sekayi-service-mascot" src={image} alt={alt} />
              </span>
              <span className="sekayi-service-label">
                <Icon aria-hidden="true" className="sekayi-service-icon" strokeWidth={2.5} />
                <span>{name}</span>
                <ChevronRight aria-hidden="true" className="sekayi-service-arrow" strokeWidth={2.5} />
              </span>
            </a>
          ))}
        </nav>
      </div>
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
