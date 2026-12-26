import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'

import { resolveSekayiSurface } from './appRouting.js'
import { queryClient } from './queryClient.js'
import SekayiAppShell from './SekayiAppShell.jsx'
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
        <SekayiAppShell activeSurface={activeSurface} basePath={basePath} />
      </ErrorBoundary>
    </QueryClientProvider>
  </React.StrictMode>,
)
