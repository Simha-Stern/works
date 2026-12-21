import { useEffect, useState } from 'react'
import { getJob, type Job, type JobLocation } from '../api/jobs'

const workModeLabels: Record<NonNullable<JobLocation['workMode']>, string> = {
  remote: 'עבודה מרחוק',
  hybrid: 'עבודה היברידית',
  on_site: 'עבודה מהמשרד'
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(value))
}

function getLocationLabel(location: JobLocation): string {
  const place = [location.city, location.region, location.address].filter(Boolean).join(', ')
  const mode = location.workMode ? workModeLabels[location.workMode] : null
  return [place, mode].filter(Boolean).join(' · ')
}

function getSalaryLabel(job: Job): string | null {
  if (job.salaryMin == null && job.salaryMax == null) return job.salaryOriginalText

  const formatter = new Intl.NumberFormat('he-IL')
  const range = job.salaryMin != null && job.salaryMax != null
    ? `${formatter.format(job.salaryMin)}–${formatter.format(job.salaryMax)}`
    : formatter.format(job.salaryMin ?? job.salaryMax ?? 0)
  return `${range}${job.salaryCurrency ? ` ${job.salaryCurrency}` : ''}${job.salaryUnit ? ` / ${job.salaryUnit}` : ''}`
}

export function JobDetails({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<Job | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    getJob(jobId, controller.signal)
      .then(setJob)
      .catch((loadError: unknown) => {
        if (loadError instanceof DOMException && loadError.name === 'AbortError') return
        setError(loadError instanceof Error ? loadError.message : 'אירעה שגיאה בטעינת פרטי המשרה')
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [jobId])

  if (isLoading) {
    return (
      <div className="state-panel" role="status">
        <span className="loading-spinner" aria-hidden="true" />
        <p>טוענים את פרטי המשרה...</p>
      </div>
    )
  }

  if (error || !job) {
    return (
      <div className="job-details-page">
        <a className="back-link" href="#">← חזרה לכל המשרות</a>
        <div className="state-panel error-panel" role="alert">
          <span className="state-icon" aria-hidden="true">!</span>
          <h3>לא הצלחנו לטעון את פרטי המשרה</h3>
          <p>{error ?? 'המשרה לא נמצאה'}</p>
        </div>
      </div>
    )
  }

  const salary = getSalaryLabel(job)
  const requirementItems = [
    ['ניסיון', job.requirements.experience],
    ['השכלה', job.requirements.education],
    ['מיומנויות', job.requirements.skills?.join(', ')],
    ['שפות', job.requirements.languages?.join(', ')],
    ['הכשרות', job.requirements.training?.join(', ')],
    ['רישיונות', job.requirements.licenses?.join(', ')]
  ].filter((item): item is [string, string] => typeof item[1] === 'string' && item[1].length > 0)

  return (
    <div className="job-details-page">
      <a className="back-link" href="#">← חזרה לכל המשרות</a>
      <article className="job-details-card">
        <header className="job-details-header">
          <div>
            <p className="job-details-category">{job.category || job.subcategory || job.jobType || 'משרה'}</p>
            <h1 id="page-title">{job.title}</h1>
            <p className="job-details-company">{job.companyName || 'מעסיק לא צוין'}</p>
          </div>
          {job.applicationDeadline && (
            <div className="deadline-badge">
              <span>מועד הגשה</span>
              <strong>{formatDate(job.applicationDeadline)}</strong>
            </div>
          )}
        </header>

        <div className="job-summary-grid">
          {job.locations.length > 0 && (
            <div><span>מיקום</span><strong>{job.locations.map(getLocationLabel).filter(Boolean).join(' · ')}</strong></div>
          )}
          {job.employmentScope && <div><span>היקף משרה</span><strong>{job.employmentScope}</strong></div>}
          {job.employmentType && <div><span>סוג העסקה</span><strong>{job.employmentType}</strong></div>}
          {job.seniority && <div><span>וותק</span><strong>{job.seniority}</strong></div>}
          {salary && <div><span>שכר</span><strong>{salary}</strong></div>}
          {job.startDate && <div><span>תאריך תחילה</span><strong>{formatDate(job.startDate)}</strong></div>}
        </div>

        {job.description && (
          <section className="job-detail-section">
            <h2>תיאור המשרה</h2>
            <p>{job.description}</p>
          </section>
        )}

        {job.responsibilities && (
          <section className="job-detail-section">
            <h2>תחומי אחריות</h2>
            <p>{job.responsibilities}</p>
          </section>
        )}

        {requirementItems.length > 0 && (
          <section className="job-detail-section">
            <h2>דרישות</h2>
            <dl className="requirement-list">
              {requirementItems.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {job.applicationMethods.length > 0 && (
          <section className="job-detail-section">
            <h2>אופן הגשת מועמדות</h2>
            <div className="application-methods">
              {job.applicationMethods.map((method, index) => (
                <div key={`${method.type}-${method.value}-${index}`}>
                  {method.type === 'url'
                    ? <a href={method.value} target="_blank" rel="noreferrer">{method.instructions || method.value}</a>
                    : <strong>{method.value}</strong>}
                  {method.instructions && method.type !== 'url' && <span>{method.instructions}</span>}
                </div>
              ))}
            </div>
          </section>
        )}

        {job.conditions && (
          <section className="job-detail-section">
            <h2>תנאים נוספים</h2>
            <p>{job.conditions}</p>
          </section>
        )}
      </article>
    </div>
  )
}
