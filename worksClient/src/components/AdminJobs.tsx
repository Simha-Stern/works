import { useState } from 'react'

type Job = {
  id: string
  title: string
  status: string
  tenantId?: string
  companyName: string | null
  description: string | null
  reviewNote?: string | null
  updatedAt: string
}

type Credentials = {
  secret: string
  role: 'viewer' | 'editor' | 'operator' | 'approver' | 'manager'
  actorId: string
  tenantId: string
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'

function credentialsHeaders(credentials: Credentials, idempotency = false): HeadersInit {
  const headers: Record<string, string> = {
    'x-admin-secret': credentials.secret,
    'x-admin-role': credentials.role,
    'x-admin-actor-id': credentials.actorId || 'admin-ui'
  }
  if (credentials.tenantId) headers['x-tenant-id'] = credentials.tenantId
  if (idempotency) headers['idempotency-key'] = `admin-ui-${crypto.randomUUID()}`
  return headers
}

async function requestJson(url: string, options: RequestInit) {
  const response = await fetch(url, options)
  const body: unknown = await response.json()
  if (!response.ok) {
    const error = (body as { error?: { message?: string } }).error
    throw new Error(error?.message ?? `שגיאה ${response.status}`)
  }
  return body
}

export function AdminJobs() {
  const [credentials, setCredentials] = useState<Credentials>({
    secret: '',
    role: 'operator',
    actorId: '',
    tenantId: 'default'
  })
  const [jobs, setJobs] = useState<Job[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [draftTitle, setDraftTitle] = useState('')
  const [draftDescription, setDraftDescription] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function loadJobs() {
    setError('')
    try {
      const body = await requestJson(`${API_BASE_URL}/admin/jobs?limit=100`, {
        headers: credentialsHeaders(credentials)
      }) as { data: Job[] }
      setJobs(body.data)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'טעינת המשרות נכשלה')
    }
  }

  async function selectJob(job: Job) {
    setSelectedId(job.id)
    setError('')
    try {
      const body = await requestJson(`${API_BASE_URL}/admin/jobs/${encodeURIComponent(job.id)}`, {
        headers: credentialsHeaders(credentials)
      }) as { data: Job }
      setDraftTitle(body.data.title)
      setDraftDescription(body.data.description ?? '')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'טעינת המשרה נכשלה')
    }
  }

  async function saveJob() {
    setError('')
    setMessage('')
    try {
      await requestJson(`${API_BASE_URL}/admin/jobs/${encodeURIComponent(selectedId)}`, {
        method: 'PATCH',
        headers: { ...credentialsHeaders(credentials), 'content-type': 'application/json' },
        body: JSON.stringify({ title: draftTitle, description: draftDescription })
      })
      setMessage('המשרה נשמרה')
      await loadJobs()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'שמירת המשרה נכשלה')
    }
  }

  async function changeStatus(status: 'pending_review' | 'needs_correction' | 'approved' | 'rejected') {
    setError('')
    setMessage('')
    try {
      await requestJson(`${API_BASE_URL}/admin/jobs/${encodeURIComponent(selectedId)}/status`, {
        method: 'POST',
        headers: { ...credentialsHeaders(credentials), 'content-type': 'application/json' },
        body: JSON.stringify({ status, reason: reason || undefined })
      })
      setMessage('החלטת הבדיקה נשמרה')
      await loadJobs()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'עדכון הסטטוס נכשל')
    }
  }

  return (
    <section className="admin-panel">
      <div className="page-intro">
        <p className="eyebrow">ניהול ובקרה</p>
        <h1 id="page-title">סקירת משרות</h1>
      </div>

      <div className="admin-credentials">
        <label>סוד מנהל
          <input type="password" value={credentials.secret} onChange={(event) => setCredentials({ ...credentials, secret: event.target.value })} />
        </label>
        <label>תפקיד
          <select value={credentials.role} onChange={(event) => setCredentials({ ...credentials, role: event.target.value as Credentials['role'] })}>
            <option value="viewer">צופה</option>
            <option value="editor">עורך</option>
            <option value="operator">מפעיל</option>
            <option value="approver">מאשר</option>
            <option value="manager">מנהל</option>
          </select>
        </label>
        <label>מזהה עורך
          <input value={credentials.actorId} onChange={(event) => setCredentials({ ...credentials, actorId: event.target.value })} />
        </label>
        <label>Organization/Tenant
          <input value={credentials.tenantId} onChange={(event) => setCredentials({ ...credentials, tenantId: event.target.value })} />
        </label>
        <button type="button" onClick={() => void loadJobs()}>התחבר</button>
      </div>

      {error && <p className="admin-error" role="alert">{error}</p>}
      {message && <p className="admin-message" role="status">{message}</p>}

      <div className="admin-grid">
        <aside className="admin-list">
          {jobs.map((job) => (
            <button type="button" key={job.id} className={selectedId === job.id ? 'active' : ''} onClick={() => void selectJob(job)}>
              <strong>{job.title}</strong>
              <span>{job.status}</span>
            </button>
          ))}
          {jobs.length === 0 && <p>אין משרות להצגה</p>}
        </aside>

        {selectedId && (
          <div className="admin-editor">
            <label>כותרת
              <input value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} />
            </label>
            <label>תיאור
              <textarea value={draftDescription} onChange={(event) => setDraftDescription(event.target.value)} />
            </label>
            <label>הערה לבדיקה / בקשת תיקון
              <textarea value={reason} onChange={(event) => setReason(event.target.value)} />
            </label>
            <div className="admin-actions">
              <button type="button" onClick={() => void saveJob()}>שמירת עריכה</button>
              <button type="button" onClick={() => void changeStatus('pending_review')}>שליחה לבדיקה</button>
              <button type="button" onClick={() => void changeStatus('needs_correction')}>בקשת תיקון</button>
              <button type="button" onClick={() => void changeStatus('approved')}>אישור</button>
              <button type="button" className="danger" onClick={() => void changeStatus('rejected')}>דחייה</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
