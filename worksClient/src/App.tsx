import { useEffect, useState } from 'react'
import { JobsList } from './components/JobsList'
import { JobDetails } from './components/JobDetails'
import { SubscriptionForm } from './components/SubscriptionForm'
import { SubscriptionManager } from './components/SubscriptionManager'
import { AdminJobs } from './components/AdminJobs'
import './App.css'

function getJobIdFromHash(): string | null {
  const match = window.location.hash.match(/^#\/jobs\/([^/?#]+)\/?$/)
  return match ? decodeURIComponent(match[1]) : null
}

function getSubscriptionRouteFromHash(): { mode: 'manage' | 'unsubscribe'; token: string } | null {
  const match = window.location.hash.match(/^#\/subscriptions\/(manage|unsubscribe)\/([^/?#]+)\/?$/)
  if (!match) return null
  return { mode: match[1] as 'manage' | 'unsubscribe', token: decodeURIComponent(match[2]) }
}

function isAdminHash(): boolean {
  return window.location.hash === '#/admin'
}

function App() {
  const [selectedJobId, setSelectedJobId] = useState<string | null>(getJobIdFromHash)
  const [isAdmin, setIsAdmin] = useState(isAdminHash)
  const [subscriptionRoute, setSubscriptionRoute] = useState(getSubscriptionRouteFromHash)

  useEffect(() => {
    const handleHashChange = () => {
      setSelectedJobId(getJobIdFromHash())
      setIsAdmin(isAdminHash())
      setSubscriptionRoute(getSubscriptionRouteFromHash())
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  return (
    <main className="app-shell" dir="rtl">
      <header className="site-header">
        <a className="brand" href="/" aria-label="משרות - ראשי">
          <span className="brand-mark" aria-hidden="true">מ</span>
          <span>משרות</span>
        </a>
        <span className="header-caption">הזדמנויות מתחילות כאן</span>
        <nav className="site-nav">
          <a href="#/admin">ניהול</a>
        </nav>
      </header>

      <section className="jobs-page" aria-labelledby="page-title">
        {subscriptionRoute
          ? <SubscriptionManager token={subscriptionRoute.token} mode={subscriptionRoute.mode} />
          : isAdmin
          ? <AdminJobs />
          : selectedJobId
          ? <JobDetails jobId={selectedJobId} />
          : (
              <>
                <div className="page-intro">
                  <p className="eyebrow">הצעד הבא בקריירה שלך</p>
                  <h1 id="page-title">המשרות שלנו</h1>
                  <p className="page-description">
                    כל ההזדמנויות במקום אחד. אולי המשרה הבאה שלך נמצאת כאן.
                  </p>
                </div>
                <JobsList />
                <SubscriptionForm />
              </>
            )}
      </section>

      <footer className="site-footer">מוצאים את המקום הנכון להתפתח בו</footer>
    </main>
  )
}

export default App
