import { useEffect, useRef, useState } from 'react'

// Focus timer: pick a subject and topic, a focus length, a break length and how many
// Pomodoros in a row (a "set"). A set of 3 runs Focus → Break → Focus → Break → Focus
// on its own. Each finished focus block is saved as a Pomodoro session.
//
// The timer works from end times, not by counting down every second, so it stays
// right when the tab is in the background or the laptop sleeps. Phases that ended
// while you were away are caught up (and their focus blocks saved) when you return.

export const DEFAULT_PLAN = {
  subject: 'General',
  topic: '',
  goal: '',
  focusMinutes: 25,
  breakMinutes: 5,
  rounds: 1,
}

const STORAGE_KEY = 'studypals-focus-timer'
const SOUND_KEY = 'studypals-timer-sound'
const MINUTE = 60 * 1000

// --- Alerts: a short chime (Web Audio) and desktop notifications -----------------

let audioContext = null

// Browsers only allow sound after you've clicked something on the page, so the
// audio is unlocked on your first click (and again when you press Start).
export function unlockAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    if (!audioContext) audioContext = new AudioCtx()
    if (audioContext.state === 'suspended') audioContext.resume().catch(() => { })
  } catch {
    // no audio available
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', unlockAudio, { once: true, capture: true })
}

// focus-end: two falling notes · break-end: two rising notes · set-done: three rising notes
const CHIMES = {
  'focus-end': [784, 587],
  'break-end': [587, 784],
  'set-done': [523, 659, 784],
}

export function playChime(kind) {
  const notes = CHIMES[kind]
  if (!notes || !audioContext || audioContext.state !== 'running') return
  const start = audioContext.currentTime + 0.02
  notes.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator()
    const gain = audioContext.createGain()
    const at = start + index * 0.28
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9)
    oscillator.connect(gain).connect(audioContext.destination)
    oscillator.start(at)
    oscillator.stop(at + 0.95)
  })
}

export function notificationPermission() {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
}

function showDesktopNotification(message, { sticky = false } = {}) {
  if (notificationPermission() !== 'granted') return
  // No need for a system pop-up if you're looking at the app right now.
  if (document.visibilityState === 'visible' && document.hasFocus()) return
  try {
    const notification = new Notification('BuddyPals', {
      body: message,
      tag: 'studypals-timer',
      renotify: true,
      requireInteraction: sticky,
    })
    notification.onclick = () => {
      window.focus()
      notification.close()
    }
  } catch {
    // Some browsers only allow notifications from a service worker.
  }
}

export function phaseDurationMs(mode, plan) {
  return (mode === 'Focus' ? plan.focusMinutes : plan.breakMinutes) * MINUTE
}

// What comes after the current phase, or null when the set is finished.
export function nextPhase(run, plan) {
  if (run.mode === 'Focus') {
    if (run.round >= plan.rounds) return null
    return { mode: 'Break', round: run.round }
  }
  return { mode: 'Focus', round: run.round + 1 }
}

// Move through every phase that has ended by `now`.
// Returns the phase running now (or null if the set is done) and the focus blocks
// that finished along the way.
export function catchUp(run, now) {
  const finishedFocus = []
  let current = run
  while (current && current.pausedRemainingMs == null && current.endsAt <= now) {
    if (current.mode === 'Focus') finishedFocus.push({ round: current.round, endedAt: current.endsAt })
    const next = nextPhase(current, current.plan)
    current = next
      ? {
        ...current,
        mode: next.mode,
        round: next.round,
        endsAt: current.endsAt + phaseDurationMs(next.mode, current.plan),
        pausedRemainingMs: null,
      }
      : null
  }
  return { run: current, finishedFocus }
}

export function cleanPlan(plan) {
  const whole = (value, min, max, fallback) => {
    const number = Math.round(Number(value))
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
  }
  return {
    subject: (plan.subject || 'General').trim() || 'General',
    topic: (plan.topic || '').trim(),
    goal: (plan.goal || '').trim(),
    focusMinutes: whole(plan.focusMinutes, 1, 180, 25),
    breakMinutes: whole(plan.breakMinutes, 1, 60, 5),
    rounds: whole(plan.rounds, 1, 12, 1),
  }
}

// A running set read back from storage or the server. Anything incomplete or from an
// older version is ignored instead of crashing the app.
export function sanitizeRun(run) {
  if (!run || typeof run !== 'object') return null
  if (run.mode !== 'Focus' && run.mode !== 'Break') return null
  if (!run.plan || typeof run.plan !== 'object') return null
  const plan = cleanPlan({ ...DEFAULT_PLAN, ...run.plan })
  const round = Math.round(Number(run.round))
  const startedAt = Number(run.startedAt)
  const endsAt = Number(run.endsAt)
  if (!Number.isFinite(round) || round < 1 || round > plan.rounds) return null
  if (!Number.isFinite(startedAt) || !Number.isFinite(endsAt)) return null
  const paused = run.pausedRemainingMs == null ? null : Number(run.pausedRemainingMs)
  return {
    plan,
    mode: run.mode,
    round,
    startedAt,
    endsAt,
    pausedRemainingMs: Number.isFinite(paused) ? Math.max(0, paused) : null,
    sessionIds: Array.isArray(run.sessionIds) ? run.sessionIds.filter(id => Number.isInteger(id)) : [],
    userId: Number.isInteger(run.userId) ? run.userId : null,
  }
}

export function planTotalMinutes(plan) {
  return plan.rounds * plan.focusMinutes + (plan.rounds - 1) * plan.breakMinutes
}

export function phaseLabel(run) {
  if (!run) return 'READY'
  const { rounds } = run.plan
  if (run.mode === 'Focus') return rounds > 1 ? `FOCUS ${run.round} OF ${rounds}` : 'FOCUS'
  return rounds > 1 ? `BREAK · NEXT ${run.round + 1} OF ${rounds}` : 'BREAK'
}

export function formatClock(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function readStored() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
  } catch {
    return {}
  }
}

function writeStored(value) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    // Storage blocked: the timer still works, it just won't survive a refresh offline.
  }
}

export function useFocusTimer({ api, user, clockSession, clockIn, onSessionsChanged, notify }) {
  const [plan, setPlanState] = useState(() => cleanPlan({ ...DEFAULT_PLAN, ...(readStored().plan || {}) }))
  const [run, setRun] = useState(() => sanitizeRun(readStored().run))
  const [now, setNow] = useState(() => Date.now())
  const [goalPrompt, setGoalPrompt] = useState(null)
  const [soundOn, setSoundOnState] = useState(() => {
    try {
      return localStorage.getItem(SOUND_KEY) !== 'off'
    } catch {
      return true
    }
  })
  const [alertPermission, setAlertPermission] = useState(notificationPermission)

  function setSoundOn(value) {
    setSoundOnState(value)
    try {
      localStorage.setItem(SOUND_KEY, value ? 'on' : 'off')
    } catch {
      // ignore
    }
    if (value) {
      unlockAudio()
      playChime('break-end')
    }
  }

  async function requestAlerts() {
    if (notificationPermission() !== 'default') return
    try {
      setAlertPermission(await Notification.requestPermission())
    } catch {
      setAlertPermission(notificationPermission())
    }
  }

  // Notice when you change the notification setting in the browser.
  useEffect(() => {
    const check = () => setAlertPermission(notificationPermission())
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  const runRef = useRef(run)
  runRef.current = run
  // Wait for the server's copy before catching up, so a second device doesn't save
  // the same finished Pomodoros again.
  const [serverLoaded, setServerLoaded] = useState(false)
  const originalTitleRef = useRef(typeof document !== 'undefined' ? document.title : '')

  function setPlan(changes) {
    setPlanState(current => ({ ...current, ...changes }))
  }

  // A set started by someone else on this browser isn't yours to continue.
  useEffect(() => {
    if (user?.id && runRef.current?.userId != null && runRef.current.userId !== user.id) {
      setRun(null)
      setGoalPrompt(null)
    }
  }, [user?.id])

  // Restore a running set from the server (shared between your devices).
  useEffect(() => {
    if (!user?.id) return
    setServerLoaded(false)
    fetch(`${api}/api/pomodoro-state/${user.id}`)
      .then(response => (response.ok ? response.json() : null))
      .then(state => {
        const saved = state?.plan
        if (saved && typeof saved === 'object' && 'run' in saved) {
          if (saved.plan && typeof saved.plan === 'object') setPlanState(cleanPlan({ ...DEFAULT_PLAN, ...saved.plan }))
          setRun(sanitizeRun(saved.run))
        }
      })
      .catch(() => { })
      .finally(() => setServerLoaded(true))
  }, [api, user?.id])

  // Remember the plan and running set locally, and (after the first load) on the server.
  useEffect(() => {
    writeStored({ plan, run })
    if (!user?.id || !serverLoaded) return
    const timeout = window.setTimeout(() => {
      const remainingMs = run ? (run.pausedRemainingMs ?? Math.max(0, run.endsAt - Date.now())) : plan.focusMinutes * MINUTE
      fetch(`${api}/api/pomodoro-state/${user.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          running: Boolean(run && run.pausedRemainingMs == null),
          paused: Boolean(run && run.pausedRemainingMs != null),
          mode: run?.mode || 'Focus',
          duration_seconds: Math.round((run ? phaseDurationMs(run.mode, run.plan) : plan.focusMinutes * MINUTE) / 1000),
          remaining_seconds: Math.round(remainingMs / 1000),
          started_at: run ? new Date(run.startedAt).toISOString() : null,
          preset_id: null,
          plan: { plan, run },
        }),
      }).catch(() => { })
    }, 700)
    return () => window.clearTimeout(timeout)
  }, [api, user?.id, plan, run, serverLoaded])

  // Tick once a second while a phase is running, and right away when you come back.
  useEffect(() => {
    if (!run || run.pausedRemainingMs != null) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    const onVisible = () => setNow(Date.now())
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [run?.startedAt, run?.pausedRemainingMs == null, Boolean(run)])

  // One exact alarm for the end of the phase. Chrome slows repeating timers in tabs
  // that have been in the background for a while (to once a minute); a single timer
  // set for the end time still fires on time.
  useEffect(() => {
    if (!run || run.pausedRemainingMs != null) return
    const alarm = window.setTimeout(() => setNow(Date.now()), Math.max(0, run.endsAt - Date.now()) + 30)
    return () => window.clearTimeout(alarm)
  }, [run?.endsAt, run?.pausedRemainingMs])

  async function saveFocusBlock(setPlanValues, block) {
    try {
      const response = await fetch(`${api}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.id,
          subject: setPlanValues.subject,
          topic: setPlanValues.topic || 'Focus',
          mode: 'Pomodoro',
          minutes: setPlanValues.focusMinutes,
          started_at: new Date(block.endedAt - setPlanValues.focusMinutes * MINUTE).toISOString(),
          ended_at: new Date(block.endedAt).toISOString(),
          goal: setPlanValues.goal,
        }),
      })
      if (!response.ok) return null
      const saved = await response.json()
      return saved.id
    } catch (error) {
      console.error('Saving Pomodoro failed', error)
      return null
    }
  }

  function announce(message, chime, sticky = false) {
    notify?.(message)
    if (soundOn) playChime(chime)
    showDesktopNotification(message, { sticky })
  }

  // When the current phase has ended, move on (and save finished focus blocks).
  useEffect(() => {
    if (!run || run.pausedRemainingMs != null || run.endsAt > now || !user?.id || !serverLoaded) return
    const { run: next, finishedFocus } = catchUp(run, now)
    const setPlanValues = run.plan
    const earlierIds = run.sessionIds || []
    setRun(next)

    if (!next) {
      const count = setPlanValues.rounds
      announce(count > 1 ? `Set complete: ${count} Pomodoros done.` : 'Pomodoro complete.', 'set-done', true)
    } else if (next.mode === 'Break') {
      announce(`Focus ${next.round} of ${setPlanValues.rounds} done. ${setPlanValues.breakMinutes} min break.`, 'focus-end')
    } else {
      announce(`Break over. Focus ${next.round} of ${setPlanValues.rounds}.`, 'break-end')
    }

    Promise.all(finishedFocus.map(block => saveFocusBlock(setPlanValues, block))).then(ids => {
      const savedIds = ids.filter(Boolean)
      if (next) {
        setRun(current => (current && current.startedAt === next.startedAt
          ? { ...current, sessionIds: [...(current.sessionIds || []), ...savedIds] }
          : current))
      } else if (setPlanValues.goal && earlierIds.length + savedIds.length) {
        setGoalPrompt({ goal: setPlanValues.goal, ids: [...earlierIds, ...savedIds] })
      }
      if (savedIds.length) onSessionsChanged?.()
    })
  }, [now, run, user?.id, serverLoaded])

  // Show the time left in the browser tab while a set runs.
  useEffect(() => {
    if (!run) {
      document.title = originalTitleRef.current
      return
    }
    const left = Math.ceil((run.pausedRemainingMs ?? Math.max(0, run.endsAt - now)) / 1000)
    document.title = `${formatClock(left)} ${run.mode === 'Focus' ? 'Focus' : 'Break'} · BuddyPals`
  }, [run, now])

  async function start() {
    if (runRef.current || !user?.id) return
    const setPlanValues = cleanPlan(plan)
    setPlanState(setPlanValues)
    unlockAudio()
    if (notificationPermission() === 'default') requestAlerts()
    // A Pomodoro is focused work inside your working time, so make sure you're clocked in.
    if (!clockSession) await clockIn()
    const startedAt = Date.now()
    setGoalPrompt(null)
    setNow(startedAt)
    setRun({
      userId: user.id,
      plan: setPlanValues,
      mode: 'Focus',
      round: 1,
      startedAt,
      endsAt: startedAt + setPlanValues.focusMinutes * MINUTE,
      pausedRemainingMs: null,
      sessionIds: [],
    })
  }

  function pause() {
    setRun(current => (current && current.pausedRemainingMs == null
      ? { ...current, pausedRemainingMs: Math.max(0, current.endsAt - Date.now()) }
      : current))
  }

  function resume() {
    setRun(current => (current && current.pausedRemainingMs != null
      ? { ...current, endsAt: Date.now() + current.pausedRemainingMs, pausedRemainingMs: null }
      : current))
  }

  function skipBreak() {
    const nowMs = Date.now()
    setRun(current => (current && current.mode === 'Break'
      ? { ...current, endsAt: nowMs, pausedRemainingMs: null }
      : current))
    setNow(nowMs)
  }

  // Stop the set early. A focus block that hasn't finished isn't saved as a Pomodoro
  // (the time still counts as worked while you're clocked in).
  function stop() {
    const current = runRef.current
    setRun(null)
    if (current?.plan.goal && current.sessionIds?.length) {
      setGoalPrompt({ goal: current.plan.goal, ids: current.sessionIds })
    }
  }

  async function answerGoal(done) {
    const prompt = goalPrompt
    setGoalPrompt(null)
    if (!prompt) return
    try {
      await fetch(`${api}/api/sessions/goal`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: prompt.ids, done }),
      })
      onSessionsChanged?.()
    } catch (error) {
      console.error('Saving goal failed', error)
    }
  }

  const remainingSeconds = run
    ? Math.ceil((run.pausedRemainingMs ?? Math.max(0, run.endsAt - now)) / 1000)
    : cleanPlan(plan).focusMinutes * 60
  const progress = run
    ? 1 - (remainingSeconds * 1000) / phaseDurationMs(run.mode, run.plan)
    : 0

  return {
    plan,
    setPlan,
    run,
    remainingSeconds,
    progress: Math.min(1, Math.max(0, progress)),
    goalPrompt,
    soundOn,
    setSoundOn,
    alertPermission,
    requestAlerts,
    start,
    pause,
    resume,
    skipBreak,
    stop,
    answerGoal,
  }
}
