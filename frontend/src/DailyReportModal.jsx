import { useEffect, useState } from 'react'
import { ReportBody, reportDateLabel } from './ChatWidget.jsx'

// Your day, filled in from your sessions and tasks. You add what you did and
// tomorrow's plan, then post it to the group chat. Posting again the same day
// updates the report instead of adding a second one.
export function DailyReportModal({ dateKey, stats, existing, yesterdayPlan, onPost, onClose, afterMidnight = false }) {
  const [notes, setNotes] = useState(existing?.notes || '')
  const [plan, setPlan] = useState(existing?.plan || '')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setNotes(existing?.notes || '')
    setPlan(existing?.plan || '')
  }, [existing?.notes, existing?.plan])

  async function post(event) {
    event.preventDefault()
    setPosting(true)
    setError('')
    try {
      await onPost({ ...stats, date: dateKey, notes: notes.trim(), plan: plan.trim() })
      onClose()
    } catch (postError) {
      setError(postError.message || 'Couldn’t post the report. Try again.')
    } finally {
      setPosting(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal report-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div>
            <p>DAILY REPORT · {reportDateLabel(dateKey).toUpperCase()}</p>
            <h2>How did today go?</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">×</button>
        </div>

        {afterMidnight && (
          <p className="report-yesterday">It’s after midnight, so this report counts for <b>{reportDateLabel(dateKey)}</b>. Your study day ends at 4 AM.</p>
        )}

        <div className="report-preview">
          <span className="report-preview-label">Filled in from your day</span>
          <ReportBody report={{ ...stats, notes: '', plan: '' }} />
          {!stats.worked && <p className="report-hint">No worked time logged yet today.</p>}
        </div>

        {yesterdayPlan && (
          <p className="report-yesterday"><b>Yesterday you planned:</b> {yesterdayPlan}</p>
        )}

        <form onSubmit={post} className="report-form">
          <label>
            What did you do today?
            <textarea
              value={notes}
              onChange={event => setNotes(event.target.value)}
              placeholder="e.g. Finished entropy problems, revised Rankine cycle"
              rows={3}
              maxLength={2000}
            />
          </label>
          <label>
            Plan for tomorrow
            <textarea
              value={plan}
              onChange={event => setPlan(event.target.value)}
              placeholder="e.g. Start refrigeration cycles"
              rows={2}
              maxLength={1000}
            />
          </label>
          {error && <p className="chat-error">{error}</p>}
          <div className="modal-actions-row report-actions">
            <button type="button" className="secondary-button" onClick={onClose}>Later</button>
            <button type="submit" className="primary-button" disabled={posting}>
              {posting ? 'Posting…' : existing ? 'Update report' : 'Post to group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
