import { useState } from 'react'
import type { FormEvent } from 'react'
import { registerSubscription } from '../api/subscriptions'

export function SubscriptionForm() {
  const [email, setEmail] = useState('')
  const [frequency, setFrequency] = useState<'immediate' | 'daily' | 'weekly'>('weekly')
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [message, setMessage] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setStatus('loading')
    setMessage('')
    try {
      await registerSubscription(email, { frequency })
      setStatus('success')
      setMessage('נרשמת בהצלחה. יש לאמת את כתובת האימייל לפני קבלת דיוורים.')
      setEmail('')
    } catch (error) {
      setStatus('error')
      setMessage(error instanceof Error ? error.message : 'הרישום נכשל')
    }
  }

  return (
    <section className="subscription-panel" aria-labelledby="subscription-title">
      <div>
        <p className="eyebrow">עדכונים למייל</p>
        <h2 id="subscription-title">קבלו משרות שמתאימות לכם</h2>
      </div>
      <form className="subscription-form" onSubmit={submit}>
        <label>
          כתובת אימייל
          <input
            type="email"
            required
            maxLength={320}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
          />
        </label>
        <label>
          תדירות
          <select value={frequency} onChange={(event) => setFrequency(event.target.value as typeof frequency)}>
            <option value="immediate">מיידית</option>
            <option value="daily">יומית</option>
            <option value="weekly">שבועית</option>
          </select>
        </label>
        <label className="subscription-consent">
          <input type="checkbox" required />
          <span>אני מאשר/ת קבלת דיוורים ומתעדכן/ת בהעדפות שלי.</span>
        </label>
        <button type="submit" disabled={status === 'loading'}>
          {status === 'loading' ? 'נרשם...' : 'הרשמה'}
        </button>
      </form>
      {message && (
        <p className={status === 'error' ? 'subscription-error' : 'subscription-message'} role="status">
          {message}
        </p>
      )}
    </section>
  )
}
