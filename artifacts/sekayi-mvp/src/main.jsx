import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'

import { resolveSekayiSurface } from './appRouting.js'
import { queryClient } from './queryClient.js'

const HomeApp = lazy(() => import('./modules/home/SekayiHome.jsx'))
const RouteNotice = lazy(() => import('./modules/home/SekayiHome.jsx').then((module) => ({ default: module.SekayiRouteNotice })))
const MarketApp = lazy(() => import('./App.jsx'))
const AdminAuthApp = lazy(() => import('./AdminAuthApp.jsx'))
const WorkersApp = lazy(() => import('./modules/workers/WorkersApp.jsx'))
const JobsApp = lazy(() => import('./modules/jobs/SekayiJobsApp.jsx'))
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
const pathname = window.location.pathname
const activeSurface = resolveSekayiSurface(pathname, basePath, window.location.search)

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
          : activeSurface === 'workers'
            ? <Suspense fallback={<p className="workers-loading">Loading SekayiWorkers…</p>}><WorkersApp /></Suspense>
            : activeSurface === 'jobs'
              ? <Suspense fallback={<p className="sekayi-route-loading" role="status">Loading SekayiJobs…</p>}><JobsApp /></Suspense>
              : activeSurface === 'market'
                ? <Suspense fallback={<p className="market-loading">Loading SekayiMarket…</p>}><MarketApp /></Suspense>
                : activeSurface === 'home'
                  ? <Suspense fallback={<p className="sekayi-route-loading" role="status">Loading Sekayi…</p>}><HomeApp /></Suspense>
                  : <Suspense fallback={<p className="sekayi-route-loading" role="status">Loading page…</p>}><RouteNotice kind={activeSurface} basePath={basePath} /></Suspense>}
      </ErrorBoundary>
    </QueryClientProvider>
  </React.StrictMode>,
)
