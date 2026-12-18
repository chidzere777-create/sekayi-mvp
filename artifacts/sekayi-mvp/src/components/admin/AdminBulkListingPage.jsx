import { useEffect, useState } from 'react'
import { ArrowLeft, LoaderCircle, LogOut, ShieldAlert } from 'lucide-react'
import { useAuth, useClerk } from '@clerk/react'
import { CATEGORIES } from '../../App.jsx'
import { marketplaceApi } from '../../api.js'
import BulkPhotoListing from '../market/BulkPhotoListing.jsx'

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
const homePath = `${basePath}/`
const adminPath = `${basePath}/admin/bulk-listings`
const workersAdminPath = `${basePath}/admin/workers-applications`
const signInPath = `${basePath}/sign-in?redirect_url=${encodeURIComponent(adminPath)}`

export default function AdminBulkListingPage() {
  const { isLoaded, isSignedIn } = useAuth()
  const { signOut } = useClerk()
  const [access, setAccess] = useState({ state: 'checking' })
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    if (!isLoaded) return undefined
    if (!isSignedIn) {
      setAccess({ state: 'signed-out' })
      return undefined
    }

    let active = true
    setAccess({ state: 'checking' })
    marketplaceApi.listAllBulkListingSellers()
      .then((sellers) => {
        if (active) setAccess({ state: 'allowed', sellers })
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 403) setAccess({ state: 'denied' })
        else if (error.status === 401) setAccess({ state: 'signed-out' })
        else setAccess({ state: 'unavailable', message: error.message })
      })
    return () => { active = false }
  }, [isLoaded, isSignedIn, retryKey])

  if (!isLoaded || access.state === 'checking') {
    return (
      <main className="admin-access-state">
        <LoaderCircle size={24} className="admin-spinner" />
        <p>Verifying administrator access…</p>
      </main>
    )
  }

  if (access.state === 'signed-out') {
    return (
      <main className="admin-access-state">
        <a className="admin-auth-brand" href={homePath}>Sekayi</a>
        <h1>Administrator sign-in</h1>
        <p>Sign in with an authorized Sekayi administrator account to manage bulk listings.</p>
        <a className="admin-access-button primary" href={signInPath}>Continue to sign in</a>
        <a className="admin-access-back" href={homePath}><ArrowLeft size={16} /> Back to marketplace</a>
      </main>
    )
  }

  if (access.state === 'denied') {
    return (
      <main className="admin-access-state">
        <ShieldAlert size={30} />
        <h1>Administrator access only</h1>
        <p>This signed-in account is not authorized to manage Bulk Photo Listing.</p>
        <button type="button" className="admin-access-button" onClick={() => signOut({ redirectUrl: homePath })}>
          <LogOut size={16} /> Sign out
        </button>
        <a className="admin-access-back" href={homePath}><ArrowLeft size={16} /> Back to marketplace</a>
      </main>
    )
  }

  if (access.state === 'unavailable') {
    return (
      <main className="admin-access-state">
        <ShieldAlert size={30} />
        <h1>Could not verify access</h1>
        <p>{access.message || 'Administrator verification is temporarily unavailable.'}</p>
        <button type="button" className="admin-access-button" onClick={() => setRetryKey((value) => value + 1)}>
          Try again
        </button>
        <a className="admin-access-back" href={homePath}><ArrowLeft size={16} /> Back to marketplace</a>
      </main>
    )
  }

  return (
    <main className="admin-bulk-page">
      <header className="admin-bulk-header">
        <div>
          <span className="admin-kicker">SEKAYI ADMINISTRATION</span>
          <h1>Bulk Photo Listing</h1>
          <p>Assign listings to existing sellers, review each product, and publish only confirmed items.</p>
        </div>
        <div className="admin-bulk-actions">
          <a className="admin-access-button" href={workersAdminPath}>Provider applications</a>
          <a className="admin-access-button" href={homePath}><ArrowLeft size={16} /> Marketplace</a>
          <button type="button" className="admin-access-button" onClick={() => signOut({ redirectUrl: homePath })}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </header>
      <BulkPhotoListing
        categories={CATEGORIES.slice(1).map(([category]) => category)}
        initialSellers={access.sellers}
        onClose={() => window.location.assign(homePath)}
      />
    </main>
  )
}
