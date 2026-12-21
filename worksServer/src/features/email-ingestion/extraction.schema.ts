export type ExtractionJob = {
  title: string | null
  company: string | null
  role: string | null
  description: string | null
  category: string | null
  subcategory: string | null
  jobType: string | null
  employmentScope: string | null
  locations: Array<{
    city: string | null
    region: string | null
    address: string | null
    workMode: 'remote' | 'hybrid' | 'on_site' | null
  }>
  requirements: {
    experience: string | null
    education: string | null
    training: string[]
    licenses: string[]
    languages: string[]
    skills: string[]
  }
  applicationMethods: Array<{
    type: 'email' | 'phone' | 'whatsapp' | 'url' | 'other'
    value: string
    instructions: string | null
  }>
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string | null
  salaryUnit: string | null
  originalPublicationDate: string | null
  applicationDeadline: string | null
  fieldSources: Record<string, {
    originalValue: string | null
    normalizedValue: unknown
    source: 'text' | 'html' | 'subject' | 'attachment' | 'system'
    sourceKey: string | null
    confidence: number
  }>
  duplicateCandidates: Array<{ extractedJobId: string; confidence: number }>
  warnings: string[]
}

export type ExtractionResult = {
  jobs: ExtractionJob[]
  unsupported: boolean
  extra: Record<string, never>
  warnings: string[]
}

export const extractionJsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['jobs', 'unsupported', 'extra', 'warnings'],
  properties: {
    jobs: { type: 'array', items: { type: 'object', additionalProperties: false } },
    unsupported: { type: 'boolean' },
    extra: { type: 'object', additionalProperties: false },
    warnings: { type: 'array', items: { type: 'string' } }
  }
} as const
