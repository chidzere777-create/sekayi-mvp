import { useEffect, useRef, useState } from 'react'

const SESSION_KEY = 'sekayiWelcomeSeen'

export function shouldShowWelcomeSplash() {
  const currentUrl = new URL(window.location.href)
  if (currentUrl.searchParams.has('product') || currentUrl.searchParams.has('shop')) return false

  try {
    return window.sessionStorage.getItem(SESSION_KEY) !== 'true'
  } catch {
    return true
  }
}

export default function WelcomeSplash({ onComplete }) {
  const [leaving, setLeaving] = useState(false)
  const completeRef = useRef(onComplete)
  completeRef.current = onComplete

  useEffect(() => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, 'true')
    } catch {
      // The splash remains usable when browser storage is unavailable.
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const exitDelay = reducedMotion ? 900 : 1760
    const completeDelay = reducedMotion ? 1100 : 2000
    const exitTimer = window.setTimeout(() => setLeaving(true), exitDelay)
    const completeTimer = window.setTimeout(() => completeRef.current?.(), completeDelay)

    return () => {
      window.clearTimeout(exitTimer)
      window.clearTimeout(completeTimer)
    }
  }, [])

  return (
    <div
      className={`welcome-splash${leaving ? ' leaving' : ''}`}
      role="status"
      aria-label="Welcome to Sekayi"
    >
      <div className="welcome-splash-content">
        <img
          className="welcome-splash-bear"
          src={`${import.meta.env.BASE_URL}sekayi-waving-bear.webp`}
          alt=""
          draggable="false"
        />
        <p className="welcome-splash-wordmark">SEKAYI</p>
        <p className="welcome-splash-tagline">Simple • Local • Trusted</p>
        <div className="welcome-splash-copy">
          <h1>Welcome to Sekayi</h1>
          <p>Buy &amp; Sell Local</p>
        </div>
      </div>
      <div className="welcome-splash-progress" aria-hidden="true">
        <span />
      </div>
    </div>
  )
}
