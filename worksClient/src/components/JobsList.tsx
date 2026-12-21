import { useEffect, useState, type FormEvent } from 'react'
import { getAllJobs, type Job, type JobFilters } from '../api/jobs'
import { JobCard } from './JobCard'

export function JobsList() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [draftFilters, setDraftFilters] = useState<JobFilters>({})
  const [appliedFilters, setAppliedFilters] = useState<JobFilters>({})

  useEffect(() => {
    const controller = new AbortController()

    getAllJobs(appliedFilters, controller.signal)
      .then(setJobs)
      .catch((loadError: unknown) => {
        if (loadError instanceof DOMException && loadError.name === 'AbortError') return
        setError(loadError instanceof Error ? loadError.message : 'אירעה שגיאה בטעינת המשרות')
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [appliedFilters])

  const updateFilter = (key: keyof JobFilters, value: string) => {
    setDraftFilters((current) => {
      if (value === '') {
        const next = { ...current }
        delete next[key]
        return next
      }
      if (key === 'salaryMin' || key === 'salaryMax') {
        return { ...current, [key]: Number(value) }
      }
      return { ...current, [key]: value }
    })
  }

  const applyFilters = (event: FormEvent) => {
    event.preventDefault()
    setAppliedFilters(draftFilters)
  }

  const clearFilters = () => {
    setDraftFilters({})
    setAppliedFilters({})
  }

  return (
    <section className="jobs-section" aria-label="רשימת משרות">
      <form className="jobs-filters" onSubmit={applyFilters}>
        <label>
          תחום
          <input value={draftFilters.category ?? ''} onChange={(event) => updateFilter('category', event.target.value)} />
        </label>
        <label>
          אזור
          <input value={draftFilters.region ?? ''} onChange={(event) => updateFilter('region', event.target.value)} />
        </label>
        <label>
          היקף
          <input value={draftFilters.employmentScope ?? ''} onChange={(event) => updateFilter('employmentScope', event.target.value)} />
        </label>
        <label>
          שכר מינימום
          <input type="number" min="0" value={draftFilters.salaryMin ?? ''} onChange={(event) => updateFilter('salaryMin', event.target.value)} />
        </label>
        <label>
          שכר מקסימום
          <input type="number" min="0" value={draftFilters.salaryMax ?? ''} onChange={(event) => updateFilter('salaryMax', event.target.value)} />
        </label>
        <label>
          ניסיון
          <input value={draftFilters.experience ?? ''} onChange={(event) => updateFilter('experience', event.target.value)} />
        </label>
        <label>
          השכלה
          <input value={draftFilters.education ?? ''} onChange={(event) => updateFilter('education', event.target.value)} />
        </label>
        <label>
          מתאריך פרסום
          <input type="date" value={draftFilters.dateFrom ?? ''} onChange={(event) => updateFilter('dateFrom', event.target.value)} />
        </label>
        <label>
          עד תאריך פרסום
          <input type="date" value={draftFilters.dateTo ?? ''} onChange={(event) => updateFilter('dateTo', event.target.value)} />
        </label>
        <div className="filter-actions">
          <button type="submit">סינון</button>
          <button type="button" className="clear-filter" onClick={clearFilters}>ניקוי</button>
        </div>
      </form>
      <div className="jobs-section-heading">
        <h2>משרות פתוחות להזדמנות</h2>
        {!isLoading && !error && (
          <span className="jobs-count">{jobs.length} משרות</span>
        )}
      </div>

      {isLoading && (
        <div className="state-panel" role="status">
          <span className="loading-spinner" aria-hidden="true" />
          <p>טוענים את כל המשרות...</p>
        </div>
      )}

      {!isLoading && error && (
        <div className="state-panel error-panel" role="alert">
          <span className="state-icon" aria-hidden="true">!</span>
          <h3>לא הצלחנו לטעון את המשרות</h3>
          <p>{error}</p>
        </div>
      )}

      {!isLoading && !error && jobs.length === 0 && (
        <div className="state-panel">
          <span className="state-icon" aria-hidden="true">✦</span>
          <h3>אין כרגע משרות להצגה</h3>
          <p>כדאי לחזור בקרוב ולבדוק הזדמנויות חדשות.</p>
        </div>
      )}

      {!isLoading && !error && jobs.length > 0 && (
        <div className="jobs-grid">
          {jobs.map((job) => <JobCard key={job.id} job={job} />)}
        </div>
      )}
    </section>
  )
}
