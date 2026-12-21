export type JobStatus =
  | 'new'
  | 'pending_review'
  | 'needs_correction'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'closed'
  | 'expired'

export interface JobLocation {
  city?: string | null
  region?: string | null
  address?: string | null
  workMode?: 'remote' | 'hybrid' | 'on_site' | null
}

export interface JobRequirements {
  experience?: string | null
  education?: string | null
  training?: string[]
  licenses?: string[]
  languages?: string[]
  skills?: string[]
}

export interface JobApplicationMethod {
  type: 'email' | 'phone' | 'whatsapp' | 'url' | 'other'
  value: string
  instructions?: string | null
}

export interface Job {
  id: string
  tenantId?: string
  title: string
  companyName: string | null
  description: string | null
  role: string | null
  originalPublicationDate: string | null
  applicationDeadline: string | null
  category: string | null
  subcategory: string | null
  jobType: string | null
  seniority: string | null
  locations: JobLocation[]
  employmentScope: string | null
  workingHours: string | null
  workingDays: string[]
  employmentType: string | null
  conditions: string | null
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string | null
  salaryUnit: string | null
  salaryOriginalText: string | null
  requirements: JobRequirements
  applicationMethods: JobApplicationMethod[]
  responsibilities: string | null
  employeesNeeded: number | null
  startDate: string | null
  status: JobStatus
  createdAt: string
  updatedAt: string
  reviewNote?: string | null
  reviewRequestedAt?: string | null
}

interface JobsResponse {
  data: Job[]
  meta: {
    total: number
    limit: number
    offset: number
  }
}

export interface JobFilters {
  category?: string
  region?: string
  employmentScope?: string
  salaryMin?: number
  salaryMax?: number
  experience?: string
  education?: string
  dateFrom?: string
  dateTo?: string
}

interface ApiErrorResponse {
  error?: {
    message?: string
  }
}

interface JobResponse {
  data: Job
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'
const JOBS_PAGE_SIZE = 100

function isJobsResponse(value: unknown): value is JobsResponse {
  if (typeof value !== 'object' || value === null) return false

  const response = value as Partial<JobsResponse>
  return Array.isArray(response.data)
    && typeof response.meta?.total === 'number'
    && typeof response.meta?.limit === 'number'
    && typeof response.meta?.offset === 'number'
}

async function getJobsPage(offset: number, filters: JobFilters = {}, signal?: AbortSignal): Promise<JobsResponse> {
  const query = new URLSearchParams({
    limit: String(JOBS_PAGE_SIZE),
    offset: String(offset),
    sortBy: 'createdAt',
    sortOrder: 'desc'
  })
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      query.set(key, String(value))
    }
  }
  const response = await fetch(`${API_BASE_URL}/jobs?${query}`, { signal })
  const body: unknown = await response.json()

  if (!response.ok) {
    const errorResponse = body as ApiErrorResponse
    throw new Error(errorResponse.error?.message ?? `לא ניתן לטעון משרות (שגיאה ${response.status})`)
  }

  if (!isJobsResponse(body)) {
    throw new Error('השרת החזיר תשובה לא תקינה בעת טעינת המשרות')
  }

  return body
}

export async function getAllJobs(filtersOrSignal: JobFilters | AbortSignal = {}, signal?: AbortSignal): Promise<Job[]> {
  const filters = filtersOrSignal instanceof AbortSignal ? {} : filtersOrSignal
  const requestSignal = filtersOrSignal instanceof AbortSignal ? filtersOrSignal : signal
  const firstPage = await getJobsPage(0, filters, requestSignal)
  const jobs = [...firstPage.data]
  let total = firstPage.meta.total
  let offset = firstPage.data.length

  if (offset === 0 && total > 0) {
    throw new Error('טעינת המשרות נעצרה לפני שכל המשרות התקבלו')
  }

  while (offset < total) {
    const page = await getJobsPage(offset, filters, requestSignal)
    total = page.meta.total

    if (page.data.length === 0) {
      throw new Error('טעינת המשרות נעצרה לפני שכל המשרות התקבלו')
    }

    jobs.push(...page.data)
    offset += page.data.length
  }

  return jobs
}

function isJobResponse(value: unknown): value is JobResponse {
  if (typeof value !== 'object' || value === null) return false
  const response = value as Partial<JobResponse>
  return typeof response.data === 'object'
    && response.data !== null
    && typeof response.data.id === 'string'
    && typeof response.data.title === 'string'
}

export async function getJob(id: string, signal?: AbortSignal): Promise<Job> {
  const response = await fetch(`${API_BASE_URL}/jobs/${encodeURIComponent(id)}`, { signal })
  const body: unknown = await response.json()

  if (!response.ok) {
    const errorResponse = body as ApiErrorResponse
    throw new Error(errorResponse.error?.message ?? `לא ניתן לטעון את פרטי המשרה (שגיאה ${response.status})`)
  }

  if (!isJobResponse(body)) {
    throw new Error('השרת החזיר תשובה לא תקינה בעת טעינת פרטי המשרה')
  }

  return body.data
}
