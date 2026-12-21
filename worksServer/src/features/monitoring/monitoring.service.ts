export type MetricSample = {
  count: number
  failures: number
  durationsMs: number[]
}

const httpMetrics = new Map<string, MetricSample>()
const componentMetrics = new Map<string, MetricSample>()
const startedAt = Date.now()

function getSample (map: Map<string, MetricSample>, key: string): MetricSample {
  const existing = map.get(key)
  if (existing) return existing
  const created = { count: 0, failures: 0, durationsMs: [] }
  map.set(key, created)
  return created
}

function recordDuration (sample: MetricSample, durationMs: number, failed: boolean): void {
  sample.count += 1
  if (failed) sample.failures += 1
  sample.durationsMs.push(Math.max(0, durationMs))
  if (sample.durationsMs.length > 1000) sample.durationsMs.shift()
}

export function recordHttpMetric (method: string, route: string, statusCode: number, durationMs: number): void {
  recordDuration(getSample(httpMetrics, `${method} ${route}`), durationMs, statusCode >= 500)
}

export function recordComponentMetric (component: string, durationMs: number, failed = false): void {
  recordDuration(getSample(componentMetrics, component), durationMs, failed)
}

export function percentileP95 (values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.ceil(sorted.length * 0.95) - 1
  return sorted[Math.max(0, index)]
}

export function getMonitoringSnapshot () {
  const http = Object.fromEntries([...httpMetrics].map(([key, sample]) => [key, {
    count: sample.count,
    failures: sample.failures,
    p95Ms: percentileP95(sample.durationsMs)
  }]))
  const components = Object.fromEntries([...componentMetrics].map(([key, sample]) => [key, {
    count: sample.count,
    failures: sample.failures,
    p95Ms: percentileP95(sample.durationsMs)
  }]))
  return {
    status: 'ok',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    http,
    components
  }
}

export function calculateTitleAccuracy (references: Array<string | null>, predictions: Array<string | null>): number {
  if (references.length !== predictions.length) throw new Error('Title samples must have matching lengths')
  if (references.length === 0) return 1
  let exact = 0
  for (let i = 0; i < references.length; i += 1) {
    const normalize = (value: string | null) => value?.trim().replace(/\s+/g, ' ').toLowerCase() ?? ''
    if (normalize(references[i]) === normalize(predictions[i])) exact += 1
  }
  return exact / references.length
}

export function calculateRequiredFieldCompleteness (
  records: Array<Record<string, unknown>>,
  requiredFields: string[]
): number {
  if (records.length === 0 || requiredFields.length === 0) return 1
  let present = 0
  let total = 0
  for (const record of records) {
    for (const field of requiredFields) {
      total += 1
      if (record[field] !== null && record[field] !== undefined && record[field] !== '') present += 1
    }
  }
  return present / total
}

export function calculateHallucinationRate (
  predictions: Array<Record<string, unknown>>,
  allowedValues: Array<Record<string, unknown>>
): number {
  if (predictions.length === 0) return 0
  let hallucinated = 0
  for (const prediction of predictions) {
    const title = typeof prediction.title === 'string' ? prediction.title.trim().toLowerCase() : ''
    if (title && !allowedValues.some((allowed) =>
      typeof allowed.title === 'string' && allowed.title.trim().toLowerCase() === title
    )) hallucinated += 1
  }
  return hallucinated / predictions.length
}

export function calculateDuplicateDetectionRate (
  isDuplicate: boolean[],
  detectedDuplicate: boolean[]
): number {
  if (isDuplicate.length !== detectedDuplicate.length) throw new Error('Duplicate samples must have matching lengths')
  const unequivocal = isDuplicate.map((value, index) => value ? detectedDuplicate[index] : null).filter((value) => value !== null)
  if (unequivocal.length === 0) return 1
  return unequivocal.filter(Boolean).length / unequivocal.length
}
