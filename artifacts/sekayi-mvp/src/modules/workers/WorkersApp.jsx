import { useEffect, useState } from 'react'
import WorkersHome from './WorkersHome.jsx'

function readInitialTheme() {
  try {
    const stored = localStorage.getItem('sekayiTheme')
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // Keep the module usable when browser storage is unavailable.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export default function WorkersApp({ initialTab = "discover" }) {
  const [theme, setTheme] = useState(readInitialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('sekayiTheme', theme)
    } catch {
      // Theme changes still apply to the current page without storage.
    }
  }, [theme])

  return <WorkersHome theme={theme} onThemeChange={setTheme} initialTab={initialTab} />
}
