import type { Job, JobLocation } from '../api/jobs'

const statusLabels: Record<Job['status'], string> = {
  new: 'חדשה',
  pending_review: 'בבדיקה',
  needs_correction: 'נדרשים תיקונים',
  approved: 'מאושרת',
  published: 'מפורסמת',
  rejected: 'נדחתה',
  closed: 'נסגרה',
  expired: 'פג תוקף'
}

const workModeLabels: Record<NonNullable<JobLocation['workMode']>, string> = {
  remote: 'עבודה מרחוק',
  hybrid: 'עבודה היברידית',
  on_site: 'עבודה מהמשרד'
}

function getLocationLabel(locations: JobLocation[]): string | null {
  const location = locations.find((item) => item.city || item.region || item.workMode)
  if (!location) return null

  const place = [location.city, location.region].filter(Boolean).join(', ')
  const mode = location.workMode ? workModeLabels[location.workMode] : null
  return [place, mode].filter(Boolean).join(' · ')
}

function getSalaryLabel(job: Job): string | null {
  if (job.salaryMin == null && job.salaryMax == null) return null

  const formatter = new Intl.NumberFormat('he-IL')
  const range = job.salaryMin != null && job.salaryMax != null
    ? `${formatter.format(job.salaryMin)}–${formatter.format(job.salaryMax)}`
    : formatter.format(job.salaryMin ?? job.salaryMax ?? 0)
  const currency = job.salaryCurrency ? ` ${job.salaryCurrency}` : ''
  const unit = job.salaryUnit ? ` / ${job.salaryUnit}` : ''

  return `${range}${currency}${unit}`
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(value))
}

export function JobCard({ job }: { job: Job }) {
  const location = getLocationLabel(job.locations)
  const salary = getSalaryLabel(job)

  return (
    <article className="job-card">
      <div className="job-card-topline">
        <span className="job-category">{job.category || job.jobType || 'משרה'}</span>
        <span className={`job-status status-${job.status}`}>{statusLabels[job.status]}</span>
      </div>

      <h3>{job.title}</h3>
      <p className="job-company">{job.companyName || 'מעסיק לא צוין'}</p>

      {job.description && <p className="job-description">{job.description}</p>}

      <div className="job-details">
        {location && <span><span aria-hidden="true">⌖</span>{location}</span>}
        {job.employmentScope && <span><span aria-hidden="true">◷</span>{job.employmentScope}</span>}
        {job.seniority && <span><span aria-hidden="true">◇</span>{job.seniority}</span>}
        {salary && <span><span aria-hidden="true">₪</span>{salary}</span>}
      </div>

      <a className="job-card-footer" href={`#/jobs/${encodeURIComponent(job.id)}`} aria-label={`לפרטים על ${job.title}`}>
        <span>פורסמה {formatDate(job.createdAt)}</span>
        <span className="job-card-arrow" aria-hidden="true">←</span>
      </a>
    </article>
  )
}
