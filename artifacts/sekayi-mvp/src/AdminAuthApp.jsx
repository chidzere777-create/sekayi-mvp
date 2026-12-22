import { ClerkProvider, SignIn, SignUp } from '@clerk/react'
import { publishableKeyFromHost } from '@clerk/react/internal'
import AdminBulkListingPage from './components/admin/AdminBulkListingPage.jsx'
import AdminWorkersApplicationsPage from './components/admin/AdminWorkersApplicationsPage.jsx'
import AdminWorkersDisputesPage from './components/admin/AdminWorkersDisputesPage.jsx'
import AdminJobsPage from './components/admin/AdminJobsPage.jsx'
import './components/admin/AdminBulkListingPage.css'

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
const bulkListingsPath = `${basePath}/admin/bulk-listings`
const workersApplicationsPath = `${basePath}/admin/workers-applications`
const workersDisputesPath = `${basePath}/admin/workers-disputes`
const jobsPath = `${basePath}/admin/jobs`
const signInPath = `${basePath}/sign-in`
const signUpPath = `${basePath}/sign-up`
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
)
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL

const sekayiAppearance = {
  theme: 'simple',
  variables: {
    colorPrimary: '#1f5d3a',
    colorForeground: '#1c2a1f',
    colorMutedForeground: '#5d6759',
    colorDanger: '#a32a22',
    colorBackground: '#fffcf5',
    colorInput: '#fffcf5',
    colorInputForeground: '#1c2a1f',
    colorNeutral: '#1c2a1f',
    fontFamily: "'DM Sans', system-ui, sans-serif",
    borderRadius: '0.75rem',
  },
  elements: {
    rootBox: { width: '100%', display: 'flex', justifyContent: 'center' },
    cardBox: {
      width: 'min(100%, 440px)',
      borderRadius: '1rem',
      overflow: 'hidden',
      boxShadow: '0 16px 48px rgba(28, 42, 31, 0.16)',
    },
    headerTitle: { color: '#1c2a1f', fontFamily: "'Bricolage Grotesque', sans-serif" },
    headerSubtitle: { color: '#5d6759' },
    formFieldLabel: { color: '#1c2a1f' },
    formFieldInput: { color: '#1c2a1f', backgroundColor: '#fffcf5' },
    formButtonPrimary: { backgroundColor: '#1f5d3a' },
    footerActionLink: { color: '#1f5d3a' },
    footerActionText: { color: '#5d6759' },
  },
}

function AuthRoutes() {
  const pathname = window.location.pathname
  const requestedRedirect = new URLSearchParams(window.location.search).get('redirect_url')
  const redirectPath = [bulkListingsPath, workersApplicationsPath, workersDisputesPath, jobsPath].includes(requestedRedirect)
    ? requestedRedirect
    : bulkListingsPath

  if (pathname.startsWith(`${basePath}/sign-in`)) {
    return (
      <main className="admin-auth-page">
        <a className="admin-auth-brand" href={`${basePath}/`}>Sekayi</a>
        <SignIn
          routing="path"
          path={signInPath}
          signUpUrl={signUpPath}
          forceRedirectUrl={redirectPath}
          appearance={sekayiAppearance}
        />
      </main>
    )
  }

  if (pathname.startsWith(`${basePath}/sign-up`)) {
    return (
      <main className="admin-auth-page">
        <a className="admin-auth-brand" href={`${basePath}/`}>Sekayi</a>
        <SignUp
          routing="path"
          path={signUpPath}
          signInUrl={signInPath}
          forceRedirectUrl={redirectPath}
          appearance={sekayiAppearance}
        />
      </main>
    )
  }

  if (pathname === bulkListingsPath || pathname === `${bulkListingsPath}/`) {
    return <AdminBulkListingPage />
  }

  if (
    pathname === workersApplicationsPath ||
    pathname === `${workersApplicationsPath}/`
  ) {
    return <AdminWorkersApplicationsPage />
  }

  if (pathname === workersDisputesPath || pathname === `${workersDisputesPath}/`) {
    return <AdminWorkersDisputesPage />
  }

  if (pathname === jobsPath || pathname === `${jobsPath}/`) {
    return <AdminJobsPage />
  }

  window.location.replace(`${basePath}/`)
  return null
}

export default function AdminAuthApp() {
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={sekayiAppearance}
      signInUrl={signInPath}
      signUpUrl={signUpPath}
    >
      <AuthRoutes />
    </ClerkProvider>
  )
}
