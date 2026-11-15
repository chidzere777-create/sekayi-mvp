import React, { Suspense, lazy } from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

const AdminAuthApp = lazy(() => import('./AdminAuthApp.jsx'))
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
const pathname = window.location.pathname
const isAdminAuthPath = [
  `${basePath}/admin/`,
  `${basePath}/sign-in`,
  `${basePath}/sign-up`,
].some((prefix) => pathname.startsWith(prefix))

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
    <ErrorBoundary>
      {isAdminAuthPath
        ? <Suspense fallback={<p className="admin-auth-loading">Loading administrator access…</p>}><AdminAuthApp /></Suspense>
        : <App />}
    </ErrorBoundary>
  </React.StrictMode>,
)
