import { ArrowLeft, Moon, Sun } from 'lucide-react'
import { getMarketHref } from '../../appRouting.js'
import './workers.css'

export default function WorkersHome({ theme, onThemeChange }) {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
  const marketHref = getMarketHref(basePath)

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
        <section className="workers-welcome" aria-labelledby="workers-title">
          <p className="workers-eyebrow">A new module within Sekayi</p>
          <h1 id="workers-title">
            Work <span>•</span> Skills <span>•</span> Opportunities
          </h1>
          <p className="workers-intro">
            SekayiWorkers is being introduced alongside SekayiMarket, with the same local spirit and familiar Sekayi experience.
          </p>
          <a className="workers-market-button" href={marketHref}>
            <ArrowLeft size={17} aria-hidden="true" />
            Return to SekayiMarket
          </a>
        </section>

        <p className="workers-preview-note">
          This is the initial Workers preview shell. Services and employment features are not available here yet.
        </p>
      </main>
    </div>
  )
}
