import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  getSubscriptionPreferences,
  updateSubscriptionPreferences,
  unsubscribeSubscription,
  type SubscriptionPreferences
} from '../api/subscriptions'

export function SubscriptionManager({ token, mode }: { token: string; mode: 'manage' | 'unsubscribe' }) {
  const [preferences, setPreferences] = useState<SubscriptionPreferences>({
    categories: [],
    regions: [],
    employmentScopes: [],
    salaryMin: null,
    salaryMax: null,
    frequency: 'weekly',
    audienceGroupIds: []
  })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (mode === 'unsubscribe') {
      unsubscribeSubscription(token).then(() => {
        setMessage('הוסרת מדיוור בהצלחה.')
        setLoading(false)
      }).catch((caught) => {
        setError(caught instanceof Error ? caught.message : 'ההסרה נכשלה')
        setLoading(false)
      })
      return
    }
    getSubscriptionPreferences(token).then((result) => {
      setPreferences(result.preferences)
      setLoading(false)
    }).catch((caught) => {
      setError(caught instanceof Error ? caught.message : 'טעינת ההעדפות נכשלה')
      setLoading(false)
    })
  }, [mode, token])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    try {
      await updateSubscriptionPreferences(token, preferences)
      setMessage('ההעדפות עודכנו בהצלחה.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'עדכון ההעדפות נכשל')
    }
  }

  async function unsubscribe() {
    setError('')
    try {
      await unsubscribeSubscription(token)
      setMessage('הוסרת מדיוור בהצלחה.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ההסרה נכשלה')
    }
  }

  if (loading) return <p>טוען...</p>

  return (
    <section className="subscription-panel subscription-manager">
      {mode === 'unsubscribe' ? (
        <>
          <h2>הסרת דיוור</h2>
          {message && <p className="subscription-message" role="status">{message}</p>}
          {error && <p className="subscription-error" role="alert">{error}</p>}
        </>
      ) : (
        <>
          <h2>עדכון העדפות מנוי</h2>
          {error && <p className="subscription-error" role="alert">{error}</p>}
          {message && <p className="subscription-message" role="status">{message}</p>}
          <form className="subscription-form" onSubmit={submit}>
            <label>
              תדירות
              <select
                value={preferences.frequency}
                onChange={(event) => setPreferences({ ...preferences, frequency: event.target.value as SubscriptionPreferences['frequency'] })}
              >
                <option value="immediate">מיידית</option>
                <option value="daily">יומית</option>
                <option value="weekly">שבועית</option>
              </select>
            </label>
            <button type="submit">שמירת העדפות</button>
            <button type="button" className="unsubscribe-button" onClick={unsubscribe}>הסרה מדיוור</button>
          </form>
        </>
      )}
    </section>
  )
}
