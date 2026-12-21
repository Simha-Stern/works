export interface SubscriptionPreferences {
  categories: string[]
  regions: string[]
  employmentScopes: string[]
  salaryMin: number | null
  salaryMax: number | null
  frequency: 'immediate' | 'daily' | 'weekly'
  audienceGroupIds: string[]
}

interface SubscriptionRegisterResponse {
  data: {
    id: string
    status: 'pending'
  }
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1'

export async function getSubscriptionPreferences(token: string): Promise<{
  status: string
  preferences: SubscriptionPreferences
  consentGranted: boolean
}> {
  const response = await fetch(`${API_BASE_URL}/subscriptions/manage/${encodeURIComponent(token)}`)
  const body = await response.json() as { data?: { status: string; preferences: SubscriptionPreferences; consentGranted: boolean }; error?: { message?: string } }
  if (!response.ok) throw new Error(body.error?.message ?? 'טעינת המנוי נכשלה')
  if (!body.data) throw new Error('השרת החזיר תשובה לא תקינה')
  return body.data
}

export async function updateSubscriptionPreferences(token: string, preferences: SubscriptionPreferences): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/subscriptions/manage/${encodeURIComponent(token)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(preferences)
  })
  if (!response.ok) {
    const body = await response.json() as { error?: { message?: string } }
    throw new Error(body.error?.message ?? 'עדכון ההעדפות נכשל')
  }
}

export async function unsubscribeSubscription(token: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/subscriptions/manage/${encodeURIComponent(token)}/unsubscribe`, {
    method: 'POST'
  })
  if (!response.ok) {
    const body = await response.json() as { error?: { message?: string } }
    throw new Error(body.error?.message ?? 'ההסרה נכשלה')
  }
}

export async function registerSubscription (
  email: string,
  preferences: Partial<SubscriptionPreferences> = {}
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/subscriptions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      consent: true,
      consentTextVersion: '2026-12-1',
      preferences
    })
  })
  const body: unknown = await response.json()

  if (!response.ok) {
    const error = body as { error?: { message?: string } }
    throw new Error(error.error?.message ?? 'הרישום למנויים נכשל')
  }

  const result = body as Partial<SubscriptionRegisterResponse>
  if (!result.data || result.data.status !== 'pending') {
    throw new Error('השרת החזיר תשובה לא תקינה לרישום המנוי')
  }
}
