import { Bell, BellOff, Minus, Pause, Play, Plus, SkipForward, Square, Volume2, VolumeX } from 'lucide-react'
import { cleanPlan, formatClock, phaseLabel, planTotalMinutes } from './focusTimer.js'

// Round timer face. `tone` is 'dark' (Timer page) or 'light' (Overview card).
export function TimerFace({ timer, tone = 'dark', size = 'large' }) {
  const { run, remainingSeconds, progress } = timer
  const rounds = run ? run.plan.rounds : cleanPlan(timer.plan).rounds
  return (
    <div className={`focus-face focus-face-${tone} focus-face-${size}`}>
      <div
        className={`focus-ring${run?.mode === 'Break' ? ' is-break' : ''}`}
        style={{ '--progress': progress }}
      >
        <div className="focus-ring-inner">
          <strong>{formatClock(remainingSeconds)}</strong>
          <span>{run?.pausedRemainingMs != null ? 'PAUSED' : phaseLabel(run)}</span>
        </div>
      </div>
      {rounds > 1 && (
        <div className="focus-dots" aria-label={run ? `Pomodoro ${run.round} of ${rounds}` : `${rounds} Pomodoros`}>
          {Array.from({ length: rounds }, (_, index) => {
            const number = index + 1
            let state = 'todo'
            if (run && (number < run.round || (number === run.round && run.mode === 'Break'))) state = 'done'
            else if (run && number === run.round) state = 'now'
            return <i key={number} className={`focus-dot ${state}`} />
          })}
        </div>
      )}
    </div>
  )
}

export function TimerControls({ timer, compact = false }) {
  const { run } = timer
  if (!run) {
    return (
      <div className="focus-controls">
        <button type="button" className="focus-primary" onClick={timer.start}>
          <Play size={15} fill="currentColor" /> {compact ? 'Start' : 'Start focus'}
        </button>
      </div>
    )
  }
  const paused = run.pausedRemainingMs != null
  return (
    <div className="focus-controls">
      <button type="button" className="focus-primary" onClick={paused ? timer.resume : timer.pause}>
        {paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
        {paused ? 'Resume' : 'Pause'}
      </button>
      {run.mode === 'Break' && (
        <button type="button" className="focus-secondary" onClick={timer.skipBreak}>
          <SkipForward size={14} /> Skip break
        </button>
      )}
      <button type="button" className="focus-secondary" onClick={timer.stop} title="Stop this set">
        <Square size={13} fill="currentColor" /> Stop
      </button>
    </div>
  )
}

// Shows whether you'll be alerted when a phase ends, with a way to fix it.
export function AlertStatus({ timer }) {
  const { alertPermission, soundOn } = timer
  return (
    <div className="focus-alerts">
      {alertPermission === 'granted' && (
        <span className="focus-alert on"><Bell size={12} /> Desktop alerts on</span>
      )}
      {alertPermission === 'default' && (
        <button type="button" className="focus-alert off" onClick={timer.requestAlerts}>
          <BellOff size={12} /> Desktop alerts off · <u>Turn on</u>
        </button>
      )}
      {alertPermission === 'denied' && (
        <span
          className="focus-alert blocked"
          title="Click the icon at the left of the address bar → Notifications → Allow, then reload the page."
        >
          <BellOff size={12} /> Alerts blocked · allow in the address-bar icon (left of the URL)
        </span>
      )}
      <button
        type="button"
        className={soundOn ? 'focus-alert on' : 'focus-alert off'}
        onClick={() => timer.setSoundOn(!soundOn)}
        title={soundOn ? 'Turn the chime off' : 'Turn the chime on'}
      >
        {soundOn ? <Volume2 size={12} /> : <VolumeX size={12} />} Sound {soundOn ? 'on' : 'off'}
      </button>
    </div>
  )
}

export function GoalPrompt({ timer }) {
  if (!timer.goalPrompt) return null
  return (
    <div className="focus-goal-prompt">
      <span>Did you finish your goal?</span>
      <strong>{timer.goalPrompt.goal}</strong>
      <div>
        <button type="button" className="focus-primary" onClick={() => timer.answerGoal(true)}>Done</button>
        <button type="button" className="focus-secondary" onClick={() => timer.answerGoal(false)}>Not yet</button>
      </div>
    </div>
  )
}

function MinutesField({ label, value, onChange, max, disabled }) {
  return (
    <label className="focus-field focus-minutes">
      <span className="focus-label">{label}</span>
      <span className="focus-minutes-box">
        <input
          type="number"
          min={1}
          max={max}
          value={value}
          onChange={event => onChange(event.target.value)}
          disabled={disabled}
        />
        <span>min</span>
      </span>
    </label>
  )
}

// Subject → topic → length → how many in a row → optional goal.
export function TimerSetup({ timer, subjectNames, recentTopics, onNewSubject, deletableSubjects = {}, onDeleteSubject }) {
  const { plan, setPlan, run } = timer
  const locked = Boolean(run)
  const clean = cleanPlan(plan)
  const topics = recentTopics(clean.subject)
  // General is always there for focus that isn't tied to a subject.
  const subjectChips = subjectNames.some(name => name.toLowerCase() === 'general')
    ? subjectNames
    : ['General', ...subjectNames]
  const total = planTotalMinutes(clean)
  const endsAt = new Date(Date.now() + total * 60 * 1000)

  return (
    <section className="focus-setup">
      <div className="focus-setup-heading">
        <div><p className="eyebrow">NEXT FOCUS</p><h3>Set up your Pomodoro</h3></div>
        {locked && <span className="focus-locked">Running · stop to change</span>}
      </div>

      <div className="focus-field">
        <span className="focus-label">Subject</span>
        <div className="focus-chips">
          {subjectChips.map(name => (
            <span className="focus-chip-wrap" key={name}>
              <button
                type="button"
                className={clean.subject.toLowerCase() === name.toLowerCase() ? 'focus-chip active' : 'focus-chip'}
                onClick={() => setPlan({ subject: name, topic: '' })}
                disabled={locked}
              >
                {name}
              </button>
              {deletableSubjects[name] && onDeleteSubject && !locked && (
                <button
                  type="button"
                  className="focus-chip-delete"
                  onClick={() => onDeleteSubject(deletableSubjects[name], name)}
                  title={`Delete ${name}`}
                  aria-label={`Delete subject ${name}`}
                >
                  ×
                </button>
              )}
            </span>
          ))}
          <button type="button" className="focus-chip focus-add" onClick={onNewSubject} disabled={locked}>
            <Plus size={11} /> Subject
          </button>
        </div>
      </div>

      <div className="focus-field">
        <span className="focus-label">Topic</span>
        <input
          className="focus-input"
          value={plan.topic}
          onChange={event => setPlan({ topic: event.target.value })}
          placeholder="What are you studying? e.g. Entropy"
          disabled={locked}
        />
        {topics.length > 0 && (
          <div className="focus-chips focus-recent">
            {topics.map(topic => (
              <button
                type="button"
                key={topic}
                className={plan.topic.trim().toLowerCase() === topic.toLowerCase() ? 'focus-chip small active' : 'focus-chip small'}
                onClick={() => setPlan({ topic })}
                disabled={locked}
              >
                {topic}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="focus-field-row">
        <MinutesField label="Focus" value={plan.focusMinutes} max={180} onChange={value => setPlan({ focusMinutes: value })} disabled={locked} />
        <MinutesField label="Break" value={plan.breakMinutes} max={60} onChange={value => setPlan({ breakMinutes: value })} disabled={locked} />
      </div>

      <div className="focus-field">
        <span className="focus-label">Pomodoros in a row</span>
        <div className="focus-stepper">
          <button type="button" onClick={() => setPlan({ rounds: Math.max(1, clean.rounds - 1) })} disabled={locked || clean.rounds <= 1} aria-label="Fewer"><Minus size={13} /></button>
          <strong>{clean.rounds}</strong>
          <button type="button" onClick={() => setPlan({ rounds: Math.min(12, clean.rounds + 1) })} disabled={locked || clean.rounds >= 12} aria-label="More"><Plus size={13} /></button>
          <span className="focus-sequence">
            {Array.from({ length: clean.rounds }, (_, index) => (
              <span key={index}>
                <i className="seq-focus">Focus</i>
                {index < clean.rounds - 1 && <i className="seq-break">Break</i>}
              </span>
            ))}
          </span>
        </div>
      </div>

      <div className="focus-field">
        <span className="focus-label">Goal <small>(optional)</small></span>
        <input
          className="focus-input"
          value={plan.goal}
          onChange={event => setPlan({ goal: event.target.value })}
          placeholder="What will you finish? e.g. Solve 10 problems"
          disabled={locked}
        />
      </div>

      <p className="focus-summary">
        {clean.rounds} × {clean.focusMinutes} min focus
        {clean.rounds > 1 ? ` with ${clean.breakMinutes} min breaks` : ''}
        {' · '}{total} min total
        {!locked && ` · ends around ${endsAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
      </p>
    </section>
  )
}
