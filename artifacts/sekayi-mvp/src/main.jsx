import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'

import { resolveSekayiSurface } from './appRouting.js'
import { queryClient } from './queryClient.js'

const MarketApp = lazy(() => import('./App.jsx'))
const SekayiWelcomeHome = lazy(() => import('./SekayiWelcomeHome.jsx'))
const SekayiJobsComingSoon = lazy(() => import('./SekayiJobsComingSoon.jsx'))
const AdminAuthApp = lazy(() => import('./AdminAuthApp.jsx'))
const WorkersApp = lazy(() => import('./modules/workers/WorkersApp.jsx'))
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
const pathname = window.location.pathname
const activeSurface = resolveSekayiSurface(pathname, basePath)

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: '20px', fontFamily: 'Arial' }}>
          <h1>SEKAYI ERROR</h1>
          <pre style={{ whiteSpace: 'pre-wrap' }}>{this.state.error.toString()}</pre>
        </div>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        {activeSurface === 'admin-auth'
          ? <Suspense fallback={<p className="admin-auth-loading">Loading administrator access…</p>}><AdminAuthApp /></Suspense>
          : activeSurface === 'home'
            ? <Suspense fallback={<p className="market-loading">Loading Sekayi…</p>}><SekayiWelcomeHome /></Suspense>
          : activeSurface === 'jobs'
            ? <Suspense fallback={<p className="jobs-soon-loading">Loading SekayiJobs…</p>}><SekayiJobsComingSoon /></Suspense>
            : activeSurface === 'workers'
              ? <Suspense fallback={<p className="workers-loading">Loading SekayiWorkers…</p>}><WorkersApp initialTab="discover" /></Suspense>
            : activeSurface === 'market'
              ? <Suspense fallback={<p className="market-loading">Loading SekayiMarket…</p>}><MarketApp /></Suspense>
              : <Suspense fallback={<p className="market-loading">Loading page…</p>}><main className="sekayi-not-found"><h1>Page not found</h1><a href={`${basePath || ''}/`}>Return to Sekayi home</a></main></Suspense>}
      </ErrorBoundary>
    </QueryClientProvider>
  </React.StrictMode>,
)
