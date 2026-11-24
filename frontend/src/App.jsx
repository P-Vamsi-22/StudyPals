import { useEffect, useMemo, useState } from 'react'
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Flame,
  LayoutDashboard, ListChecks, LogOut, Play, Plus, Settings, ArrowLeft,
  Square, Timer, Trophy, Users, Zap, BookOpen,
} from 'lucide-react'
import Syllabus from './Syllabus.jsx'
import './App.css'

const API = import.meta.env.VITE_API_URL || 'https://studypals-tx4y.onrender.com'

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function GoogleLogin({ onLogin }) {
  const [googleClientId, setGoogleClientId] = useState(
    import.meta.env.VITE_GOOGLE_CLIENT_ID || '',
  )
  const [googleReady, setGoogleReady] = useState(false)
  const [error, setError] = useState('')
  const [isSigningIn, setIsSigningIn] = useState(false)

  useEffect(() => {
    if (googleClientId) return
    fetch(`${API}/api/config/google`)
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(config => setGoogleClientId(config.client_id))
      .catch(() => setError('Unable to load Google sign-in configuration'))
  }, [])

  useEffect(() => {
    if (!googleClientId) return
    const existing = document.querySelector('script[data-google-identity]')
    if (existing) {
      existing.onload = initializeGoogle
      if (window.google?.accounts?.id) initializeGoogle()
      return
    }
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.defer = true
    script.dataset.googleIdentity = 'true'
    script.onload = initializeGoogle
    document.head.appendChild(script)
  }, [googleClientId])

  function initializeGoogle() {
    if (!window.google?.accounts?.id) return
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: handleCredential,
    })
    window.google.accounts.id.renderButton(document.querySelector('#google-sign-in'), {
      theme: 'outline',
      size: 'large',
      shape: 'rectangular',
      text: 'continue_with',
      width: 280,
    })
    setGoogleReady(true)
  }

  async function handleCredential(response) {
    setError('')
    setIsSigningIn(true)
    try {
      const result = await fetch(`${API}/api/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: response.credential }),
      })
      if (!result.ok) {
        const body = await result.json()
        throw new Error(body.detail || 'Google sign-in failed')
      }
      const user = await result.json()
      localStorage.setItem('fivefold-user', JSON.stringify(user))
      onLogin(user)
    } catch (authError) {
      setError(authError.message)
    } finally {
      setIsSigningIn(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-art" aria-hidden="true">
        <div className="orbit orbit-one"><span>1</span></div>
        <div className="orbit orbit-two"><span>5</span></div>
        <div className="art-copy">
          <span>THE GROUP STUDY ROOM</span>
          <h2>One goal.<br />Five minds.</h2>
        </div>
      </section>
      <section className="login-panel">
        <div className="brand"><div className="brand-mark"><Zap size={18} fill="currentColor" /></div>FIVEFOLD</div>
        <div className="login-card">
          <p className="eyebrow">WELCOME BACK</p>
          <h1>Ready to put in<br />the hours?</h1>
          <p>Sign in to sync focus time, checklists, streaks, and progress with the group.</p>
          {googleClientId
            ? <div id="google-sign-in" className="google-sign-in" />
            : <button className="google-placeholder" disabled>
              Loading Google sign-in…
            </button>
          }
          {isSigningIn && <p className="oauth-note" role="status">Signing you in…</p>}
          {!googleClientId && !error && <p className="oauth-note">Loading OAuth configuration…</p>}
          {googleReady && <p className="oauth-note">Google sign-in is ready.</p>}
          {error && <p className="oauth-error">{error}</p>}
        </div>
      </section>
    </main>
  )
}

function App() {
  const today = new Date()
  const todayKey = localDateKey(today)
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('fivefold-user'))
    } catch {
      return null
    }
  })
  const [users, setUsers] = useState([])
  const [sessions, setSessions] = useState([])
  const [tasks, setTasks] = useState([])
  const checklistTasks = useMemo(() => tasks.filter(task => !task.start_time && !task.end_time), [tasks])
  const calendarEvents = useMemo(() => tasks.filter(task => Boolean(task.start_time || task.end_time)), [tasks])
  const [activePage, setActivePage] = useState('Overview')
  const [isRunning, setIsRunning] = useState(false)
  const [seconds, setSeconds] = useState(25 * 60)
  const [clockSeconds, setClockSeconds] = useState(0)
  const [clockSession, setClockSession] = useState(null)
  const [notification, setNotification] = useState('')
  const [focusLength, setFocusLength] = useState(25)
  const [breakLength, setBreakLength] = useState(5)
  const [mode, setMode] = useState('Focus')
  const [showManual, setShowManual] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [taskTitle, setTaskTitle] = useState('')
  const [calendarMonth, setCalendarMonth] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  )
  const [clockElapsedSeconds, setClockElapsedSeconds] = useState(0)
  const [pomodoros, setPomodoros] = useState([])
  const [subjects, setSubjects] = useState([])
  const [showSubjectModal, setShowSubjectModal] = useState(false)
  const [editingSubject, setEditingSubject] = useState(null)
  const [pomodoroSubjectTarget, setPomodoroSubjectTarget] = useState('')
  const [dashboardSubject, setDashboardSubject] = useState('ALL')
  const [selectedPomodoro, setSelectedPomodoro] = useState(null)
  const [presetName, setPresetName] = useState('')
  const [presetSubject, setPresetSubject] = useState('General')
  const [presetTopic, setPresetTopic] = useState('')
  const [presetFocus, setPresetFocus] = useState(25)
  const [presetBreak, setPresetBreak] = useState(5)
  const [editingPomodoro, setEditingPomodoro] = useState(null)
  const [selectedMemberId, setSelectedMemberId] = useState(null)
  const [memberPeriod, setMemberPeriod] = useState('Today')
  const [memberDate, setMemberDate] = useState(todayKey)
  const [showCalendarEvent, setShowCalendarEvent] = useState(false)
  const [calendarEventDate, setCalendarEventDate] = useState(todayKey)
  const [editingCalendarEvent, setEditingCalendarEvent] = useState(null)

  async function refreshData() {
    try {
      const [usersRes, sessionsRes, tasksRes, pomodorosRes, subjectsRes] = await Promise.allSettled([
        fetch(`${API}/api/users`),
        fetch(`${API}/api/sessions`),
        fetch(`${API}/api/tasks`),
        fetch(`${API}/api/pomodoros`),
        fetch(`${API}/api/subjects`),
      ])
      if (usersRes.status === 'fulfilled' && usersRes.value.ok) {
        const liveUsers = await usersRes.value.json()
        setUsers(liveUsers)
        setUser(current => {
          if (!current) return current
          return liveUsers.find(member => member.id === current.id) || current
        })
      }
      if (sessionsRes.status === 'fulfilled' && sessionsRes.value.ok) {
        setSessions(await sessionsRes.value.json())
      }
      if (tasksRes.status === 'fulfilled' && tasksRes.value.ok) {
        setTasks(await tasksRes.value.json())
      }
      if (pomodorosRes.status === 'fulfilled' && pomodorosRes.value.ok) {
        const presets = await pomodorosRes.value.json()
        setPomodoros(presets)
        setSelectedPomodoro(current => current || presets[0] || null)
      }
      if (subjectsRes.status === 'fulfilled' && subjectsRes.value.ok) {
        setSubjects(await subjectsRes.value.json())
      }
    } catch (err) {
      console.error('refreshData error', err)
    }
  }

  async function saveSubject({ name, description }) {
    if (!name.trim()) return
    const isEdit = Boolean(editingSubject?.id)
    const url = isEdit ? `${API}/api/subjects/${editingSubject.id}` : `${API}/api/subjects`
    const method = isEdit ? 'PUT' : 'POST'
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: user.id,
        name: name.trim(),
        description: (description || '').trim(),
      }),
    })
    if (res.ok) {
      setShowSubjectModal(false)
      setEditingSubject(null)
      await refreshData()
    }
  }

  async function deleteSubject(subjectId) {
    if (!window.confirm('Delete this subject?')) return
    const res = await fetch(`${API}/api/subjects/${subjectId}`, { method: 'DELETE' })
    if (res.ok) await refreshData()
  }

  useEffect(() => {
    refreshData().catch(() => { })
  }, [user?.id])

  useEffect(() => {
    if (activePage !== 'Calendar') return
    fetch(`${API}/api/tasks`)
      .then(response => response.ok ? response.json() : null)
      .then(data => data && setTasks(data))
      .catch(() => { })
  }, [activePage])

  useEffect(() => {
    if (!user?.id) return
    fetch(`${API}/api/pomodoro-state/${user.id}`)
      .then(response => response.ok ? response.json() : null)
      .then(state => {
        if (!state) return
        setMode(state.mode || 'Focus')
        setSeconds(state.remaining_seconds || state.duration_seconds || (25 * 60))
        if (state.mode === 'Focus') setFocusLength(Math.max(1, Math.round(state.duration_seconds / 60)))
        else setBreakLength(Math.max(1, Math.round(state.duration_seconds / 60)))
        setIsRunning(Boolean(state.running))
        if (state.preset_id) {
          setSelectedPomodoro(current => {
            if (Array.isArray(pomodoros)) {
              return pomodoros.find(item => item.id === state.preset_id) || current
            }
            return current
          })
        }
      })
      .catch(() => { })
  }, [user?.id, pomodoros])

  useEffect(() => {
    if (!user) return
    const active = sessions.find(item => item.user_id === user.id && item.ended_at == null)
    const completedClockSeconds = sessions
      .filter(item =>
        item.user_id === user.id &&
        item.mode === 'Clock in' &&
        item.ended_at &&
        localDateKey(new Date(item.started_at)) === todayKey
      )
      .reduce((total, item) => total + (item.seconds ?? ((item.minutes || 0) * 60)), 0)
    setClockSeconds(completedClockSeconds)
    if (active) {
      if (clockSession?.id !== active.id) {
        setClockSession(active)
      }
      const activeStarted = new Date(active.started_at)
      setClockElapsedSeconds(
        localDateKey(activeStarted) === todayKey
          ? Math.max(0, Math.floor((Date.now() - activeStarted.getTime()) / 1000))
          : 0,
      )
    } else if (clockSession) {
      setClockSession(null)
      setClockElapsedSeconds(0)
    }
  }, [sessions, user])

  useEffect(() => {
    if (!clockSession) return
    const timer = window.setInterval(() => {
      setClockElapsedSeconds(value => value + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [clockSession])

  useEffect(() => {
    let clockDateKey = todayKey
    const timer = window.setInterval(() => {
      const now = new Date()
      const localKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      if (localKey !== clockDateKey) {
        clockDateKey = localKey
        setClockSeconds(0)
        setClockElapsedSeconds(0)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!isRunning) return
    const timer = window.setInterval(() => {
      setSeconds(value => {
        if (value <= 1) {
          setIsRunning(false)
          const nextMode = mode === 'Focus' ? 'Break' : 'Focus'
          const message = mode === 'Focus'
            ? 'Focus session complete. Time for a break.'
            : 'Break complete. Ready for another focus session.'
          if (mode === 'Focus' && user) {
            saveSession({
              user_id: user.id,
              subject: selectedPomodoro?.subject || 'General',
              topic: selectedPomodoro?.topic || selectedPomodoro?.name || 'Pomodoro focus',
              mode: 'Pomodoro',
              minutes: selectedPomodoro?.focus_minutes || focusLength,
              started_at: new Date(Date.now() - (selectedPomodoro?.focus_minutes || focusLength) * 60000).toISOString(),
              ended_at: new Date().toISOString(),
            })
          }
          setNotification(message)
          window.setTimeout(() => setNotification(''), 5000)
          savePomodoroState(false, (nextMode === 'Focus' ? focusLength : breakLength) * 60, false)
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('FIVEFOLD', { body: message })
          }
          setMode(nextMode)
          return (nextMode === 'Focus' ? focusLength : breakLength) * 60
        }
        return value - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isRunning, mode, breakLength, focusLength])

  const mySessions = user ? sessions.filter(item => item.user_id === user.id) : []
  const todayMinutes = mySessions
    .filter(item => item.started_at && localDateKey(new Date(item.started_at)) === todayKey)
    .reduce((total, item) => total + (item.minutes || 0), 0)

  const weekSessions = useMemo(() => {
    const start = new Date(today)
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - 6)
    return mySessions.filter(item => new Date(item.started_at) >= start)
  }, [mySessions])

  const subjectStats = useMemo(() => {
    const stats = {}
    mySessions.forEach(session => {
      const sub = (session.subject || 'General').trim()
      if (!stats[sub]) {
        stats[sub] = {
          totalMinutes: 0,
          todayMinutes: 0,
          weekMinutes: 0,
          sessionCount: 0,
          topics: {},
          kinds: {},
        }
      }
      const mins = session.minutes || 0
      stats[sub].totalMinutes += mins
      stats[sub].sessionCount += 1

      if (session.started_at && localDateKey(new Date(session.started_at)) === todayKey) {
        stats[sub].todayMinutes += mins
      }

      if (session.started_at) {
        const sessionDate = new Date(session.started_at)
        const weekAgo = new Date(today)
        weekAgo.setDate(today.getDate() - 6)
        weekAgo.setHours(0, 0, 0, 0)
        if (sessionDate >= weekAgo) {
          stats[sub].weekMinutes += mins
        }
      }

      const topicName = (session.topic || 'General study').trim()
      stats[sub].topics[topicName] = (stats[sub].topics[topicName] || 0) + mins

      const kindName = (session.mode || 'Pomodoro').trim()
      stats[sub].kinds[kindName] = (stats[sub].kinds[kindName] || 0) + mins
    })
    return stats
  }, [mySessions, todayKey])

  const subjectData = useMemo(() => {
    const totals = {}
    weekSessions.forEach(item => {
      totals[item.subject] = (totals[item.subject] || 0) + item.minutes
    })
    return Object.entries(totals)
      .map(([name, minutes]) => ({ name, hours: (minutes / 60).toFixed(1) }))
      .sort((a, b) => b.hours - a.hours)
  }, [weekSessions])

  async function saveSession(payload) {
    try {
      const response = await fetch(`${API}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (response.ok) {
        const saved = await response.json()
        setSessions(prev => [saved, ...prev])
        await refreshData()
      }
    } catch (e) {
      console.error('Failed to save session', e)
    }
  }

  async function savePomodoroState(running, remaining, paused = false) {
    if (!user?.id) return
    const duration = mode === 'Focus' ? focusLength * 60 : breakLength * 60
    await fetch(`${API}/api/pomodoro-state/${user.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        running,
        paused,
        mode,
        duration_seconds: running ? remaining : duration,
        remaining_seconds: remaining,
        started_at: running ? new Date().toISOString() : null,
        preset_id: selectedPomodoro?.id || null,
      }),
    }).catch(() => { })
  }

  function stopTimer() {
    savePomodoroState(false, seconds, true)
    setIsRunning(false)
  }

  async function clockIn() {
    if (!user) return
    try {
      const response = await fetch(`${API}/api/sessions/clock-in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.id,
          subject: 'General',
          topic: 'Clocked work',
        }),
      })
      if (response.ok) {
        const active = await response.json()
        setClockSession(active)
        setSessions(prev => [active, ...prev])
        setClockSeconds(0)
        await refreshData()
      }
    } catch (error) {
      console.error('Clock-in failed', error)
    }
  }

  async function clockOut() {
    if (!clockSession) return
    try {
      const sessionId = clockSession.id
      setClockSession(null)
      const response = await fetch(`${API}/api/sessions/${sessionId}/clock-out`, {
        method: 'POST',
      })
      if (response.ok) {
        const ended = await response.json()
        setSessions(prev => prev.map(s => s.id === ended.id ? ended : s))
        setClockSeconds(0)
        await refreshData()
      }
    } catch (error) {
      console.error('Clock-out failed', error)
    }
  }

  async function startPomodoro() {
    if ('Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission()
    }
    await savePomodoroState(true, seconds, false)
    setIsRunning(true)
  }

  async function createPomodoro(event) {
    event.preventDefault()
    if (!presetName.trim()) return
    const response = await fetch(`${API}/api/pomodoros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: user.id,
        name: presetName.trim(),
        subject: presetSubject.trim() || 'General',
        topic: presetTopic.trim(),
        focus_minutes: presetFocus,
        break_minutes: presetBreak,
      }),
    })
    if (response.ok) {
      setPresetName('')
      setPresetTopic('')
      await refreshData()
    }
  }

  async function deletePomodoro(presetId) {
    const response = await fetch(`${API}/api/pomodoros/${presetId}`, { method: 'DELETE' })
    if (response.ok) {
      if (selectedPomodoro?.id === presetId) setSelectedPomodoro(null)
      await refreshData()
    }
  }

  function beginEditingPomodoro(preset) {
    setEditingPomodoro({
      ...preset,
    })
  }

  async function savePomodoroEdit(event) {
    event.preventDefault()
    if (!editingPomodoro?.name.trim()) return
    const response = await fetch(`${API}/api/pomodoros/${editingPomodoro.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: user.id,
        name: editingPomodoro.name.trim(),
        subject: editingPomodoro.subject.trim() || 'General',
        topic: editingPomodoro.topic?.trim() || '',
        focus_minutes: Number(editingPomodoro.focus_minutes),
        break_minutes: Number(editingPomodoro.break_minutes),
        sub_tasks: Array.isArray(editingPomodoro.sub_tasks) ? editingPomodoro.sub_tasks : [],
      }),
    })
    if (response.ok) {
      setEditingPomodoro(null)
      await refreshData()
    }
  }

  function selectPomodoro(preset) {
    if (isRunning) return
    setSelectedPomodoro(preset)
    setFocusLength(preset.focus_minutes)
    setBreakLength(preset.break_minutes)
    setSeconds(preset.focus_minutes * 60)
    setMode('Focus')
  }

  async function addChecklist(event) {
    event.preventDefault()
    if (!taskTitle.trim() || !user) return
    const title = taskTitle.trim()
    setTaskTitle('')
    try {
      const response = await fetch(`${API}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: user.id,
          title,
          subject: 'Checklist',
          date: todayKey,
          start_time: '',
          end_time: '',
        }),
      })
      if (response.ok) {
        const newTask = await response.json()
        setTasks(prev => [...prev, newTask])
        await refreshData()
      }
    } catch (err) {
      console.error('Failed to create task', err)
    }
  }

  function signOut() {
    localStorage.removeItem('fivefold-user')
    setUser(null)
  }

  const timeLabel = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
  const totalClockSeconds = clockSeconds + clockElapsedSeconds
  const clockTimeLabel = `${String(Math.floor(totalClockSeconds / 3600)).padStart(2, '0')}:${String(Math.floor((totalClockSeconds % 3600) / 60)).padStart(2, '0')}:${String(totalClockSeconds % 60).padStart(2, '0')}`
  const weekDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today)
    date.setDate(today.getDate() - 6 + index)
    return date
  })

  const subjectGroups = useMemo(() => {
    const map = new Map()
    subjects.forEach(sub => {
      const key = (sub.name || 'General').trim().toLowerCase()
      map.set(key, {
        id: sub.id,
        name: sub.name.trim(),
        description: sub.description || '',
        presets: [],
      })
    })

    pomodoros.forEach(preset => {
      const subName = (preset.subject || 'General').trim()
      const key = subName.toLowerCase()
      if (!map.has(key)) {
        map.set(key, {
          id: null,
          name: subName,
          description: '',
          presets: [],
        })
      }
      map.get(key).presets.push(preset)
    })

    if (map.size === 0) {
      map.set('general', {
        id: null,
        name: 'General',
        description: 'General study & focus',
        presets: [],
      })
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [subjects, pomodoros])

  const pomodoroStats = useMemo(() => {
    const completed = mySessions.filter(item =>
      item.mode === 'Pomodoro' &&
      item.started_at &&
      localDateKey(new Date(item.started_at)) === todayKey
    )
    const seconds = completed.reduce((total, item) =>
      total + (item.seconds ?? ((item.minutes || 0) * 60)), 0)
    return {
      count: completed.length,
      minutes: Math.floor(seconds / 60),
      selected: selectedPomodoro
        ? completed.filter(item =>
          item.subject === selectedPomodoro.subject &&
          item.topic === (selectedPomodoro.topic || selectedPomodoro.name)
        ).length
        : 0,
    }
  }, [mySessions, todayKey, selectedPomodoro])

  const monthDays = useMemo(() => {
    const year = calendarMonth.getFullYear()
    const month = calendarMonth.getMonth()
    const first = new Date(year, month, 1)
    const mondayOffset = (first.getDay() + 6) % 7
    const gridStart = new Date(year, month, 1 - mondayOffset)
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const neededRows = Math.ceil((mondayOffset + daysInMonth) / 7)
    return Array.from({ length: neededRows * 7 }, (_, index) => {
      const date = new Date(gridStart)
      date.setDate(gridStart.getDate() + index)
      return date
    })
  }, [calendarMonth])

  function moveCalendarMonth(amount) {
    setCalendarMonth(current =>
      new Date(current.getFullYear(), current.getMonth() + amount, 1),
    )
  }

  function getPresetStats(preset) {
    const matching = sessions.filter(item =>
      item.mode === 'Pomodoro' &&
      item.subject === preset.subject &&
      item.topic === (preset.topic || preset.name)
    )
    const seconds = matching.reduce((total, item) =>
      total + (item.seconds ?? ((item.minutes || 0) * 60)), 0)
    return { count: matching.length, minutes: Math.floor(seconds / 60) }
  }

  function formatDuration(seconds) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    if (hours) return `${hours}h ${minutes}m`
    return `${minutes}m`
  }

  const selectedMember = users.find(member => member.id === selectedMemberId) || null
  const memberSessionRange = useMemo(() => {
    if (!selectedMember) return []
    if (memberPeriod === 'Date') {
      return sessions
        .filter(item => item.user_id === selectedMember.id && item.started_at && localDateKey(new Date(item.started_at)) === memberDate)
        .sort((a, b) => new Date(b.started_at) - new Date(a.started_at))
    }
    const now = new Date()
    const cutoff = new Date(now)
    if (memberPeriod === 'Today') cutoff.setHours(0, 0, 0, 0)
    if (memberPeriod === '7 days') cutoff.setDate(now.getDate() - 6)
    if (memberPeriod === '30 days') cutoff.setDate(now.getDate() - 29)
    if (memberPeriod === 'All') cutoff.setTime(0)
    return sessions
      .filter(item => item.user_id === selectedMember.id && new Date(item.started_at) >= cutoff)
      .sort((a, b) => new Date(b.started_at) - new Date(a.started_at))
  }, [sessions, selectedMember, memberPeriod, memberDate])

  const memberStats = useMemo(() => {
    if (!selectedMember) return null
    const memberSessions = memberSessionRange
    const seconds = memberSessions.reduce((total, item) =>
      total + (item.seconds ?? ((item.minutes || 0) * 60)), 0)
    const subjectTotals = {}
    memberSessions.forEach(item => {
      subjectTotals[item.subject] = (subjectTotals[item.subject] || 0) +
        (item.seconds ?? ((item.minutes || 0) * 60))
    })
    const subjects = Object.entries(subjectTotals)
      .map(([name, amount]) => ({ name, seconds: amount }))
      .sort((a, b) => b.seconds - a.seconds)
    const completedPomodoros = memberSessions.filter(item => item.mode === 'Pomodoro').length
    return { seconds, subjects, completedPomodoros }
  }, [memberSessionRange, selectedMember])

  if (!user) return <GoogleLogin onLogin={setUser} />

  return (
    <div className="app-shell">
      <aside className="icon-rail">
        <div className="rail-brand"><Zap size={18} fill="currentColor" /></div>
        {[
          ['Overview', LayoutDashboard],
          ['Timer', Timer],
          ['Calendar', CalendarDays],
          ['Syllabus', BookOpen],
          ['Group', Users],
        ].map(([label, Icon]) => (
          <button
            key={label}
            className={activePage === label ? 'rail-item active' : 'rail-item'}
            title={label}
            onClick={() => setActivePage(label)}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
        <button className="rail-item rail-profile" title="Sign out" onClick={signOut}>
          {typeof user.avatar === 'string' && user.avatar.startsWith('http')
            ? <img src={user.avatar} alt="" />
            : <span>{user.avatar?.[0] || user.name?.[0]}</span>
          }
          <span>Profile</span>
        </button>
      </aside>

      <aside className="profile-panel">
        <div className="profile-top">
          {typeof user.avatar === 'string' && user.avatar.startsWith('http')
            ? <img className="profile-photo" src={user.avatar} alt="" />
            : <div className="profile-photo profile-initial">{user.avatar?.[0] || user.name?.[0]}</div>
          }
          <span className="presence">{clockSession ? 'In' : 'Out'}</span>
          <strong className="profile-clock">{clockTimeLabel}</strong>
          <button className="clock-button" onClick={clockSession ? clockOut : clockIn}>
            {clockSession ? 'Clock out' : 'Clock in'}
          </button>
        </div>
        <div className="profile-details">
          <strong>{user.name}</strong>
          <span>{todayMinutes ? `${(todayMinutes / 60).toFixed(1)} hrs today` : 'No work logged today'}</span>
        </div>
        <div className="panel-rule" />
        <div className="members-heading"><span>GROUP MEMBERS</span><span>{users.length}</span></div>
        <div className="member-list">
          {users.map(member => (
            <button
              className="member-row"
              key={member.id}
              onClick={() => {
                setSelectedMemberId(member.id)
                setMemberPeriod('Today')
                setActivePage('Group')
              }}
              title={`Open ${member.name}'s dashboard`}
            >
              <div className={typeof member.avatar === 'string' && member.avatar.startsWith('http') ? 'member-avatar photo' : 'member-avatar'}>
                {typeof member.avatar === 'string' && member.avatar.startsWith('http')
                  ? <img src={member.avatar} alt="" />
                  : member.avatar?.[0] || member.name?.[0]
                }
              </div>
              <div><strong>{member.name}</strong><span>{member.streak ? `${member.streak} day streak` : 'Synced member'}</span></div>
              <small>{member.xp || 0} XP</small>
            </button>
          ))}
          {!users.length && <p className="empty-copy">No group members yet.</p>}
        </div>
        <button className="settings-link" onClick={() => setShowSettings(true)}><Settings size={16} /> Timer settings</button>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <nav>
            {['Overview', 'Timer', 'Calendar', 'Syllabus', 'Group'].map(label => (
              <button key={label} className={activePage === label ? 'top-link active' : 'top-link'} onClick={() => setActivePage(label)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="topbar-actions">
            <div className="topbar-xp" title="Your XP">
              <Zap size={14} fill="currentColor" />
              <strong>{user.xp || 0}</strong>
              <span>XP</span>
            </div>
            <button className="top-add" onClick={() => setShowManual(true)}><Plus size={16} /> Add work</button>
          </div>
        </header>

        {activePage === 'Overview' && (
          <div className="overview">
            <section className="welcome-card">
              <div>
                <p>GOOD {today.getHours() < 12 ? 'MORNING' : today.getHours() < 18 ? 'AFTERNOON' : 'EVENING'}</p>
                <h1>{user.name}</h1>
                <span>{todayMinutes ? 'Keep your working rhythm going.' : 'Log your first study session.'}</span>
              </div>
              <div className="sun-mark"><span /></div>
            </section>

            <section className="schedule-card">
              <div className="schedule-heading">
                <div>
                  <Clock3 size={18} />
                  <div>
                    <strong>Work schedule</strong>
                    <span>{weekDates[0].toLocaleDateString()} - {weekDates[6].toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="today-hours">
                  <strong>{(todayMinutes / 60).toFixed(1)}h</strong>
                  <span>worked today</span>
                </div>
                <div className="schedule-arrows"><button><ChevronLeft size={15} /></button><button><ChevronRight size={15} /></button></div>
              </div>
              <div className="week-strip">
                {weekDates.map((date, index) => {
                  const key = localDateKey(date)
                  const minutes = mySessions
                    .filter(item => item.started_at && localDateKey(new Date(item.started_at)) === key)
                    .reduce((total, item) => total + item.minutes, 0)
                  return (
                    <div className={key === todayKey ? 'day-cell active' : 'day-cell'} key={key}>
                      <span>{date.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                      <strong>{date.getDate()}</strong>
                      {minutes > 0 ? <small>{(minutes / 60).toFixed(1)} hrs</small> : <small>No log</small>}
                    </div>
                  )
                })}
              </div>
            </section>

            <div className="insight-grid">
              <section className="content-card timer-card">
                <div className="card-heading"><div><p>POMODORO</p><h2>{mode} timer</h2></div><button onClick={() => setShowSettings(true)}><Settings size={15} /></button></div>
                {pomodoros.length > 0 && (
                  <select
                    className="pomodoro-select"
                    value={selectedPomodoro?.id || ''}
                    onChange={event => {
                      const preset = pomodoros.find(item => item.id === Number(event.target.value))
                      if (!preset) return
                      setSelectedPomodoro(preset)
                      setFocusLength(preset.focus_minutes)
                      setBreakLength(preset.break_minutes)
                      setSeconds(preset.focus_minutes * 60)
                      setMode('Focus')
                      setIsRunning(false)
                    }}
                    disabled={isRunning}
                  >
                    {pomodoros.map(preset => (
                      <option value={preset.id} key={preset.id}>
                        {preset.name} · {preset.focus_minutes}/{preset.break_minutes} min
                      </option>
                    ))}
                  </select>
                )}
                <div className="timer-body">
                  <div className="timer-ring"><strong>{timeLabel}</strong><span>{isRunning ? 'IN SESSION' : 'READY'}</span></div>
                  <button className="timer-button" onClick={isRunning ? stopTimer : startPomodoro}>
                    {isRunning ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                    {isRunning ? 'Stop session' : 'Start session'}
                  </button>
                </div>
              </section>


              <section className="content-card checklist-card">
                <div className="card-heading"><div><p>CHECKLIST</p><h2>Today’s tasks</h2></div><span>{checklistTasks.filter(task => task.done).length}/{checklistTasks.length}</span></div>
                <form className="task-form" onSubmit={addChecklist}>
                  <input value={taskTitle} onChange={event => setTaskTitle(event.target.value)} placeholder="Add a task" />
                  <button><Plus size={15} /></button>
                </form>
                <div className="task-list">
                  {checklistTasks.map(task => (
                    <div key={task.id} className={task.done ? 'task done' : 'task'}>
                      <button
                        className="task-toggle"
                        onClick={async () => {
                          setTasks(prev => prev.map(item => item.id === task.id ? { ...item, done: !item.done } : item))
                          try {
                            await fetch(`${API}/api/tasks/${task.id}`, { method: 'PATCH' })
                            await refreshData()
                          } catch (err) {
                            console.error('Failed to toggle task', err)
                          }
                        }}
                      >
                        <span>{task.done && <Check size={12} />}</span><strong>{task.title}</strong>
                      </button>
                      <button
                        className="task-delete"
                        onClick={async () => {
                          setTasks(prev => prev.filter(item => item.id !== task.id))
                          try {
                            await fetch(`${API}/api/tasks/${task.id}`, { method: 'DELETE' })
                            await refreshData()
                          } catch (err) {
                            console.error('Failed to delete task', err)
                          }
                        }}
                        aria-label={`Delete ${task.title}`}
                        title="Delete task"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {!checklistTasks.length && <p className="empty-state">No tasks planned.</p>}
                </div>
              </section>

              <section className="content-card subject-card">
                <div className="card-heading">
                  <div>
                    <p>TIME SPENT</p>
                    <h2>Subject overview</h2>
                  </div>
                  <select
                    className="subject-filter-select"
                    value={dashboardSubject}
                    onChange={e => setDashboardSubject(e.target.value)}
                  >
                    <option value="ALL">All subjects</option>
                    {subjectGroups.map(group => (
                      <option key={group.name} value={group.name}>{group.name}</option>
                    ))}
                  </select>
                </div>

                {dashboardSubject !== 'ALL' ? (
                  (() => {
                    const stats = subjectStats[dashboardSubject] || {
                      totalMinutes: 0,
                      todayMinutes: 0,
                      weekMinutes: 0,
                      sessionCount: 0,
                      topics: {},
                      kinds: {},
                    }
                    const totalHours = (stats.totalMinutes / 60).toFixed(1)
                    const todayHours = (stats.todayMinutes / 60).toFixed(1)
                    const topicsList = Object.entries(stats.topics || {}).sort((a, b) => b[1] - a[1])
                    const kindsList = Object.entries(stats.kinds || {}).sort((a, b) => b[1] - a[1])

                    return (
                      <div className="subject-focus-view">
                        <div className="subject-focus-header">
                          <div className="subject-focus-total">
                            <strong>{totalHours}h</strong>
                            <span>total spent on {dashboardSubject}</span>
                          </div>
                          <div className="subject-stat-pills">
                            <div><span>Today</span><strong>{todayHours}h</strong></div>
                            <div><span>Sessions</span><strong>{stats.sessionCount}</strong></div>
                          </div>
                        </div>

                        {kindsList.length > 0 && (
                          <div className="subject-kinds-section">
                            <p className="topics-subheading">Time by work kind</p>
                            <div className="subject-kinds-chips">
                              {kindsList.map(([kind, mins]) => {
                                const percent = stats.totalMinutes ? Math.round((mins / stats.totalMinutes) * 100) : 0
                                return (
                                  <div className="kind-chip" key={kind}>
                                    <span className="kind-name">{kind}</span>
                                    <strong className="kind-time">{(mins / 60).toFixed(1)}h</strong>
                                    <small className="kind-pct">{percent}%</small>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )}

                        {topicsList.length > 0 ? (
                          <div className="subject-topics-section">
                            <p className="topics-subheading">Topics covered</p>
                            <div className="subject-topics-list">
                              {topicsList.slice(0, 4).map(([topic, mins]) => {
                                const percent = stats.totalMinutes ? Math.round((mins / stats.totalMinutes) * 100) : 0
                                return (
                                  <div className="subject-topic-row" key={topic}>
                                    <div className="topic-meta">
                                      <strong>{topic}</strong>
                                      <span>{(mins / 60).toFixed(1)}h ({percent}%)</span>
                                    </div>
                                    <div className="topic-bar-track">
                                      <span className="topic-bar-fill" style={{ width: `${percent}%` }} />
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        ) : (
                          !kindsList.length && <p className="empty-state">No sessions logged for {dashboardSubject} yet.</p>
                        )}
                      </div>
                    )
                  })()
                ) : (
                  <div className="subject-all-view">
                    {subjectGroups.length > 0 ? (
                      <div className="subject-breakdown-list">
                        {subjectGroups.map(group => {
                          const stats = subjectStats[group.name] || { totalMinutes: 0, sessionCount: 0, kinds: {} }
                          const hours = (stats.totalMinutes / 60).toFixed(1)
                          const maxMins = Math.max(1, ...Object.values(subjectStats).map(s => s.totalMinutes || 0))
                          const pct = Math.min(100, Math.round((stats.totalMinutes / maxMins) * 100))
                          const topKinds = Object.entries(stats.kinds || {})
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 2)
                            .map(([k, m]) => `${(m / 60).toFixed(1)}h ${k}`)
                            .join(', ')

                          return (
                            <div
                              key={group.name}
                              className="subject-breakdown-row"
                              onClick={() => setDashboardSubject(group.name)}
                              role="button"
                              tabIndex={0}
                              title={`View ${group.name} breakdown`}
                            >
                              <div className="subject-name-col">
                                <strong>{group.name}</strong>
                                <span>
                                  {stats.sessionCount} session{stats.sessionCount === 1 ? '' : 's'}
                                  {topKinds ? ` · ${topKinds}` : ''}
                                </span>
                              </div>
                              <div className="subject-time-col">
                                <strong>{hours}h</strong>
                                <div className="subject-mini-track">
                                  <span className="subject-mini-fill" style={{ width: `${pct}%` }} />
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="empty-state">No subjects recorded yet.</p>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {activePage !== 'Overview' && (
          <section className="placeholder-view">
            {activePage === 'Timer'
              ? (
                <div className="timer-workspace">
                  <header className="timer-workspace-header">
                    <div>
                      <p className="eyebrow">FOCUS TIMER</p>
                      <h2>Timer workspace</h2>
                    </div>
                  </header>
                  <div className="pomodoro-stats">
                    <div><span>Completed today</span><strong>{pomodoroStats.count}</strong></div>
                    <div><span>Focus tracked</span><strong>{pomodoroStats.minutes}<small> min</small></strong></div>
                    <div><span>Selected Pomodoros</span><strong>{pomodoroStats.selected}</strong></div>
                  </div>
                  <div className="timer-workspace-grid">
                    <section className="active-pomodoro">
                      <p className="eyebrow">{selectedPomodoro ? 'SELECTED POMODORO' : 'QUICK TIMER'}</p>
                      <h3>{selectedPomodoro?.name || 'Standard focus'}</h3>
                      <span>{selectedPomodoro ? `${selectedPomodoro.subject}${selectedPomodoro.topic ? ` · ${selectedPomodoro.topic}` : ''}` : `${focusLength} minutes focus`}</span>
                      <div className="workspace-timer-ring">
                        <strong>{timeLabel}</strong>
                        <span>{isRunning ? `${mode.toUpperCase()} SESSION` : 'READY'}</span>
                      </div>
                      <button className="workspace-start" onClick={isRunning ? stopTimer : startPomodoro}>
                        {isRunning ? <Square size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                        {isRunning ? 'Stop Pomodoro' : 'Start Pomodoro'}
                      </button>
                    </section>

                    <section className="pomodoro-library">
                      <div className="library-heading">
                        <div><p className="eyebrow">SUBJECT POMODOROS</p><h3>{subjectGroups.length} subjects</h3></div>
                        <div className="timer-header-actions">
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              setEditingSubject(null)
                              setShowSubjectModal(true)
                            }}
                          >
                            <Plus size={13} /> New Subject
                          </button>
                        </div>
                      </div>
                      <div className="subject-pomodoro-list">
                        {subjectGroups.map((group, index) => {
                          const stats = subjectStats[group.name]
                          const totalHours = stats?.totalMinutes ? (stats.totalMinutes / 60).toFixed(1) : 0
                          const kindsList = Object.entries(stats?.kinds || {}).sort((a, b) => b[1] - a[1])

                          return (
                            <section className="subject-pomodoro" key={group.name}>
                              <header>
                                <div className={`subject-index subject-index-${index % 5}`}>{group.name.slice(0, 1).toUpperCase()}</div>
                                <div className="subject-header-info">
                                  <strong>{group.name}</strong>
                                  {group.description && <span className="subject-header-desc">{group.description}</span>}
                                  <span className="subject-pomodoro-count">
                                    {group.presets.length} Pomodoro{group.presets.length === 1 ? '' : 's'}
                                    {' · '}
                                    <strong>{totalHours}h logged</strong>
                                    {kindsList.length > 0 && (
                                      <span className="subject-kinds-inline">
                                        {' (' + kindsList.map(([k, m]) => `${(m / 60).toFixed(1)}h ${k}`).join(', ') + ')'}
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <div className="subject-header-actions">
                                  <button
                                    type="button"
                                    className="add-preset-to-subject-btn"
                                    title={`Add Pomodoro to ${group.name}`}
                                    onClick={() => {
                                      setPomodoroSubjectTarget(group.name)
                                      setShowSettings(true)
                                    }}
                                  >
                                    <Plus size={13} /> Add Pomodoro
                                  </button>
                                  {group.id && (
                                    <button
                                      type="button"
                                      className="subject-delete-btn"
                                      title={`Delete ${group.name}`}
                                      onClick={() => deleteSubject(group.id)}
                                    >
                                      ×
                                    </button>
                                  )}
                                </div>
                              </header>
                              <div className="subject-pomodoro-items">
                                {group.presets.map(preset => (
                                  <div
                                    className={selectedPomodoro?.id === preset.id ? 'preset-card selected' : 'preset-card'}
                                    key={preset.id}
                                    onClick={() => selectPomodoro(preset)}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={event => {
                                      if (event.key === 'Enter' || event.key === ' ') selectPomodoro(preset)
                                    }}
                                  >
                                    {editingPomodoro?.id === preset.id ? (
                                      <form className="preset-edit-form" onSubmit={savePomodoroEdit} onClick={event => event.stopPropagation()}>
                                        <input
                                          value={editingPomodoro.name}
                                          onChange={event => setEditingPomodoro(current => ({ ...current, name: event.target.value }))}
                                          aria-label="Pomodoro title"
                                        />
                                        <input
                                          value={editingPomodoro.topic || ''}
                                          onChange={event => setEditingPomodoro(current => ({ ...current, topic: event.target.value }))}
                                          aria-label="Topic"
                                        />
                                        <input
                                          className="preset-subtasks-input"
                                          value={(editingPomodoro.sub_tasks || []).join(', ')}
                                          onChange={event => setEditingPomodoro(current => ({
                                            ...current,
                                            sub_tasks: event.target.value.split(',').map(value => value.trim()).filter(Boolean),
                                          }))}
                                          aria-label="Small tasks, separated by commas"
                                          placeholder="Small tasks, separated by commas"
                                        />
                                        <div>
                                          <input type="number" min="1" value={editingPomodoro.focus_minutes} onChange={event => setEditingPomodoro(current => ({ ...current, focus_minutes: Number(event.target.value) }))} aria-label="Focus minutes" />
                                          <input type="number" min="1" value={editingPomodoro.break_minutes} onChange={event => setEditingPomodoro(current => ({ ...current, break_minutes: Number(event.target.value) }))} aria-label="Break minutes" />
                                          <button type="submit">Save</button>
                                          <button type="button" onClick={() => setEditingPomodoro(null)}>Cancel</button>
                                        </div>
                                      </form>
                                    ) : (
                                      <>
                                        <div>
                                          <strong>{preset.name}</strong>
                                          <span>
                                            {preset.topic || 'General topic'} · {getPresetStats(preset).count} done · {getPresetStats(preset).minutes} min
                                          </span>
                                          {(preset.sub_tasks || []).length > 0 && (
                                            <div className="preset-subtasks">
                                              {preset.sub_tasks.slice(0, 3).map(task => (
                                                <span key={task}>✓ {task}</span>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                        <div className="preset-duration">
                                          <strong>{preset.focus_minutes}</strong>
                                          <span>min focus</span>
                                        </div>
                                        <div className="preset-actions">
                                          <button
                                            type="button"
                                            onClick={event => {
                                              event.stopPropagation()
                                              beginEditingPomodoro(preset)
                                            }}
                                            aria-label={`Edit ${preset.name}`}
                                          >
                                            <Settings size={12} />
                                          </button>
                                          <button
                                            type="button"
                                            className="preset-delete"
                                            onClick={event => {
                                              event.stopPropagation()
                                              deletePomodoro(preset.id)
                                            }}
                                            aria-label={`Delete ${preset.name}`}
                                          >
                                            ×
                                          </button>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                ))}
                                {!group.presets.length && (
                                  <div className="empty-subject-presets">
                                    <span>No Pomodoros created for {group.name} yet.</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPomodoroSubjectTarget(group.name)
                                        setShowSettings(true)
                                      }}
                                    >
                                      <Plus size={12} /> Add Pomodoro
                                    </button>
                                  </div>
                                )}
                              </div>
                            </section>
                          )
                        })}
                        {!subjectGroups.length && <p className="empty-state">No subjects yet. Click "+ New Subject" to create one.</p>}
                      </div>
                    </section>

                  </div>
                </div>
              )
              : activePage === 'Syllabus'
                ? <Syllabus userId={user.id} />
                : activePage === 'Group'
                  ? (
                    <div className="group-workspace">
                      <header className="group-header">
                        <div>
                          <p className="eyebrow">STUDY GROUP</p>
                          <h2>{selectedMember ? selectedMember.name : 'Group members'}</h2>
                        </div>
                        {selectedMember && (
                          <button
                            className="group-back"
                            onClick={() => setSelectedMemberId(null)}
                            aria-label="Back to all group members"
                            title="Back to all members"
                          >
                            <ArrowLeft size={16} />
                          </button>
                        )}
                      </header>

                      {!selectedMember ? (
                        <div className="group-member-grid">
                          {users.map(member => {
                            const memberSessions = sessions.filter(item => item.user_id === member.id)
                            const memberSeconds = memberSessions.reduce((total, item) =>
                              total + (item.seconds ?? ((item.minutes || 0) * 60)), 0)
                            return (
                              <button
                                className="group-member-card"
                                key={member.id}
                                onClick={() => setSelectedMemberId(member.id)}
                              >
                                <div className="group-member-avatar">
                                  {typeof member.avatar === 'string' && member.avatar.startsWith('http')
                                    ? <img src={member.avatar} alt="" />
                                    : member.avatar?.[0] || member.name?.[0]
                                  }
                                </div>
                                <div className="group-member-copy">
                                  <strong>{member.name}</strong>
                                  <span>{member.streak ? `${member.streak} day streak` : 'No streak yet'}</span>
                                </div>
                                <div className="group-member-stats">
                                  <span><strong>{formatDuration(memberSeconds)}</strong> tracked</span>
                                  <span><strong>{member.xp || 0}</strong> XP</span>
                                </div>
                              </button>
                            )
                          })}
                          {!users.length && <p className="empty-state">No group members yet.</p>}
                        </div>
                      ) : (
                        <div className="member-detail">
                          <div className="member-detail-profile">
                            <div className="group-member-avatar large">
                              {typeof selectedMember.avatar === 'string' && selectedMember.avatar.startsWith('http')
                                ? <img src={selectedMember.avatar} alt="" />
                                : selectedMember.avatar?.[0] || selectedMember.name?.[0]
                              }
                            </div>
                            <div>
                              <strong>{selectedMember.name}</strong>
                              <span>{selectedMember.email}</span>
                            </div>
                            <div className="member-period">
                              {['Today', '7 days', '30 days', 'All'].map(period => (
                                <button
                                  className={memberPeriod === period ? 'active' : ''}
                                  key={period}
                                  onClick={() => setMemberPeriod(period)}
                                >
                                  {period}
                                </button>
                              ))}
                              <div className={`member-date-picker-wrap ${memberPeriod === 'Date' ? 'active' : ''}`}>
                                <input
                                  type="date"
                                  className="member-date-input"
                                  value={memberDate}
                                  max={todayKey}
                                  onChange={event => {
                                    setMemberDate(event.target.value)
                                    setMemberPeriod('Date')
                                  }}
                                  title="Filter by specific date"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="member-stat-grid">
                            <div><span>Tracked time</span><strong>{formatDuration(memberStats?.seconds || 0)}</strong></div>
                            <div><span>Study sessions</span><strong>{memberSessionRange.length}</strong></div>
                            <div><span>Pomodoros</span><strong>{memberStats?.completedPomodoros || 0}</strong></div>
                            <div><span>XP</span><strong>{selectedMember.xp || 0}</strong></div>
                          </div>

                          <div className="member-detail-grid">
                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">SUBJECTS</p><h3>Time by subject</h3></div>
                              {memberStats?.subjects.length ? memberStats.subjects.map(subject => (
                                <div className="member-subject-row" key={subject.name}>
                                  <strong>{subject.name}</strong>
                                  <span>{formatDuration(subject.seconds)}</span>
                                  <div><span style={{ width: `${memberStats.seconds ? Math.max(5, subject.seconds / memberStats.seconds * 100) : 0}%` }} /></div>
                                </div>
                              )) : <p className="empty-state">No sessions in this period.</p>}
                            </section>

                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">CLOCK LOG</p><h3>Working sessions</h3></div>
                              <div className="member-session-list">
                                {memberSessionRange.slice(0, 12).map(item => (
                                  <div className="member-session" key={item.id}>
                                    <div>
                                      <strong>{item.subject}</strong>
                                      <span>{item.topic}</span>
                                    </div>
                                    <div>
                                      <strong>{formatDuration(item.seconds ?? ((item.minutes || 0) * 60))}</strong>
                                      <span>{new Date(item.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                                    </div>
                                  </div>
                                ))}
                                {!memberSessionRange.length && <p className="empty-state">No clock or Pomodoro entries yet.</p>}
                              </div>
                            </section>

                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">CHECKLIST</p><h3>Today’s tasks</h3></div>
                              {tasks.filter(task => task.user_id === selectedMember.id).slice(0, 8).map(task => (
                                <div className={task.done ? 'member-task done' : 'member-task'} key={task.id}>
                                  <span>{task.done ? '✓' : ''}</span>
                                  <strong>{task.title}</strong>
                                </div>
                              ))}
                              {!tasks.some(task => task.user_id === selectedMember.id) && <p className="empty-state">No tasks added.</p>}
                            </section>

                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">POMODOROS</p><h3>Preset library</h3></div>
                              {pomodoros.filter(preset => preset.user_id === selectedMember.id).map(preset => (
                                <div className="member-pomodoro" key={preset.id}>
                                  <div><strong>{preset.name}</strong><span>{preset.subject}{preset.topic ? ` · ${preset.topic}` : ''}</span></div>
                                  <strong>{preset.focus_minutes}<small>m</small></strong>
                                </div>
                              ))}
                              {!pomodoros.some(preset => preset.user_id === selectedMember.id) && <p className="empty-state">No Pomodoro presets created.</p>}
                            </section>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                  : activePage === 'Calendar'
                    ? (
                      <div className="month-calendar">
                        <header className="month-header">
                          <div>
                            <p className="eyebrow">SHARED CALENDAR</p>
                            <h2>
                              {calendarMonth.toLocaleDateString(undefined, { month: 'long' })}{' '}
                              {calendarMonth.getFullYear()}
                            </h2>
                          </div>
                          <div className="month-actions">
                            <button onClick={() => setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</button>
                            <button onClick={() => {
                              setCalendarEventDate(localDateKey(new Date()))
                              setEditingCalendarEvent(null)
                              setShowCalendarEvent(true)
                            }}>Add event</button>
                            <div>
                              <button onClick={() => moveCalendarMonth(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
                              <button onClick={() => moveCalendarMonth(1)} aria-label="Next month"><ChevronRight size={16} /></button>
                            </div>
                          </div>
                        </header>
                        <div className="month-weekdays">
                          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
                            <div className="month-weekday" key={day}>{day}</div>
                          ))}
                        </div>
                        <div className="month-grid">
                          {monthDays.map(date => {
                            const key = localDateKey(date)
                            const dayEvents = calendarEvents.filter(item =>
                              key >= item.date &&
                              key <= (item.end_date || item.date)
                            )
                            const inMonth = date.getMonth() === calendarMonth.getMonth()
                            const isToday = key === todayKey
                            const entryCount = dayEvents.length
                            return (
                              <div
                                className={`month-day${inMonth ? '' : ' outside'}${isToday ? ' today' : ''}${entryCount >= 4 ? ' dense' : entryCount >= 2 ? ' medium' : ''}`}
                                key={key}
                                onDoubleClick={() => {
                                  setCalendarEventDate(key)
                                  setEditingCalendarEvent(null)
                                  setShowCalendarEvent(true)
                                }}
                              >
                                <div className="month-day-number">{date.getDate()}</div>
                                <div className="month-entries">
                                  {dayEvents.map(item => (
                                    <button
                                      className={`calendar-plan-entry${item.done ? ' done' : ''}`}
                                      key={`event-${item.id}`}
                                      title={item.title}
                                      onDoubleClick={event => {
                                        event.stopPropagation()
                                        setCalendarEventDate(item.date)
                                        setEditingCalendarEvent(item)
                                        setShowCalendarEvent(true)
                                      }}
                                    >
                                      {item.start_time && <span>{item.start_time}{item.end_time ? `–${item.end_time}` : ''}</span>}
                                      <strong>{item.title}</strong>
                                      {item.subject && <small>{item.subject}</small>}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                    : <><p className="eyebrow">{activePage.toUpperCase()}</p><h2>{`${activePage} workspace`}</h2><div className="empty-feature"><Users size={26} /><span>No items to display yet.</span></div></>
            }
        </section>
        )}
      </main>

      {
    notification && (
      <div className="timer-toast" role="status">
        <Timer size={16} />
        <span>{notification}</span>
        <button onClick={() => setNotification('')} aria-label="Dismiss">×</button>
      </div>
    )
  }
  { showManual && <ManualModal user={user} onClose={() => setShowManual(false)} onSave={saveSession} /> }
  {
    showCalendarEvent && (
      <CalendarEventModal
        user={user}
        initialDate={calendarEventDate}
        event={editingCalendarEvent}
        onDelete={async () => {
          if (!editingCalendarEvent) return
          await fetch(`${API}/api/tasks/${editingCalendarEvent.id}`, { method: 'DELETE' })
          setShowCalendarEvent(false)
          setEditingCalendarEvent(null)
          await refreshData()
        }}
        onClose={() => setShowCalendarEvent(false)}
        onSave={async payload => {
          const isEditing = Boolean(editingCalendarEvent)
          const response = await fetch(
            isEditing ? `${API}/api/tasks/${editingCalendarEvent.id}` : `${API}/api/tasks`,
            {
              method: isEditing ? 'PUT' : 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            },
          )
          if (response.ok) {
            setShowCalendarEvent(false)
            setEditingCalendarEvent(null)
            const eventDate = new Date(`${payload.date}T00:00:00`)
            setCalendarMonth(new Date(eventDate.getFullYear(), eventDate.getMonth(), 1))
            await refreshData()
          }
        }}
      />
    )
  }
  {
    showSubjectModal && (
      <SubjectModal
        initialSubject={editingSubject}
        onClose={() => {
          setShowSubjectModal(false)
          setEditingSubject(null)
        }}
        onSave={saveSubject}
      />
    )
  }
  {
    showSettings && (
      <SettingsModal
        user={user}
        presets={pomodoros}
        subjects={subjects}
        targetSubject={pomodoroSubjectTarget}
        focusLength={focusLength}
        breakLength={breakLength}
        onClose={() => {
          setShowSettings(false)
          setPomodoroSubjectTarget('')
        }}
        onSave={(focus, rest) => {
          setFocusLength(focus)
          setBreakLength(rest)
          setSeconds(focus * 60)
          setMode('Focus')
          setShowSettings(false)
          setPomodoroSubjectTarget('')
        }}
        onPresetsChange={refreshData}
      />
    )
  }
    </div >
  )
}

function CalendarEventModal({ user, initialDate, event, onClose, onSave, onDelete }) {
  const [title, setTitle] = useState(event?.title || '')
  const [subject, setSubject] = useState(event?.subject || 'General')
  const [startDate, setStartDate] = useState(event?.date || initialDate)
  const [endDate, setEndDate] = useState(event?.end_date || event?.date || initialDate)
  const [startTime, setStartTime] = useState(event?.start_time || '')
  const [endTime, setEndTime] = useState(event?.end_time || '')

  function submit(event) {
    event.preventDefault()
    if (!title.trim()) return
    onSave({
      user_id: user.id,
      title: title.trim(),
      subject: subject.trim() || 'General',
      date: startDate,
      end_date: endDate >= startDate ? endDate : startDate,
      start_time: startTime || 'All day',
      end_time: endTime,
    })
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal calendar-event-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div><p>CALENDAR EVENT</p><h2>Plan study task</h2></div>
          <button onClick={onClose}>×</button>
        </div>
        <form onSubmit={submit}>
          <label>Task title<input value={title} onChange={event => setTitle(event.target.value)} placeholder="Revise CPU scheduling" /></label>
          <label>Subject<input value={subject} onChange={event => setSubject(event.target.value)} /></label>
          <div className="form-row">
            <label>From date<input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></label>
            <label>To date<input type="date" value={endDate} min={startDate} onChange={event => setEndDate(event.target.value)} /></label>
          </div>
          <div className="form-row">
            <label>Start time<input type="time" value={startTime} onChange={event => setStartTime(event.target.value)} /></label>
            <label>End time<input type="time" value={endTime} min={startTime} onChange={event => setEndTime(event.target.value)} /></label>
          </div>
          <div className="calendar-event-actions">
            {event && (
              <button
                type="button"
                className="calendar-delete"
                onClick={onDelete}
              >
                Delete event
              </button>
            )}
            <button className="primary-button" type="submit"><Plus size={16} /> {event ? 'Save changes' : 'Add to calendar'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ManualModal({ user, onClose, onSave }) {
  const [subject, setSubject] = useState('General')
  const [topic, setTopic] = useState('')
  const [minutes, setMinutes] = useState(60)
  const [mode, setMode] = useState('Practice')

  async function save(event) {
    event.preventDefault()
    await onSave({
      user_id: user.id,
      subject,
      topic: topic || 'General study',
      mode,
      minutes: Number(minutes),
      started_at: new Date(Date.now() - Number(minutes) * 60000).toISOString(),
      ended_at: new Date().toISOString(),
    })
    onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading"><div><p>MANUAL ENTRY</p><h2>Add working time</h2></div><button onClick={onClose}>×</button></div>
        <form onSubmit={save}>
          <label>Subject<input value={subject} onChange={event => setSubject(event.target.value)} /></label>
          <label>Topic<input value={topic} onChange={event => setTopic(event.target.value)} placeholder="What did you work on?" /></label>
          <div className="form-row"><label>Minutes<input type="number" min="1" value={minutes} onChange={event => setMinutes(event.target.value)} /></label><label>Work type<select value={mode} onChange={event => setMode(event.target.value)}>{['Practice', 'Revision', 'Lecture', 'Mock test', 'Deep work'].map(value => <option key={value}>{value}</option>)}</select></label></div>
          <button className="primary-button" type="submit"><Plus size={16} /> Add work</button>
        </form>
      </div>
    </div>
  )
}

function SubjectModal({ initialSubject, onClose, onSave }) {
  const [name, setName] = useState(initialSubject?.name || '')
  const [description, setDescription] = useState(initialSubject?.description || '')

  function handleSubmit(event) {
    event.preventDefault()
    if (!name.trim()) return
    onSave({ name: name.trim(), description: description.trim() })
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal small-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div><p>SUBJECT</p><h2>{initialSubject ? 'Edit Subject' : 'New Subject'}</h2></div>
          <button onClick={onClose}>×</button>
        </div>
        <form onSubmit={handleSubmit}>
          <label>
            Subject Name
            <input
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="e.g. Operating Systems, Mathematics..."
              autoFocus
              required
            />
          </label>
          <label>
            Description (Optional)
            <textarea
              className="modal-textarea"
              value={description}
              onChange={event => setDescription(event.target.value)}
              placeholder="What does this subject cover?"
              rows={3}
            />
          </label>
          <div className="modal-actions-row">
            <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
            <button className="primary-button" type="submit"><Plus size={15} /> {initialSubject ? 'Save Changes' : 'Create Subject'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function SettingsModal({ user, presets, subjects = [], targetSubject = '', focusLength, breakLength, onSave, onClose, onPresetsChange }) {
  const [focus, setFocus] = useState(focusLength)
  const [rest, setRest] = useState(breakLength)
  const [name, setName] = useState('')
  const [subject, setSubject] = useState(targetSubject || 'General')
  const [topic, setTopic] = useState('')
  const [subTasks, setSubTasks] = useState([])
  const [subTaskDraft, setSubTaskDraft] = useState('')

  useEffect(() => {
    if (targetSubject) setSubject(targetSubject)
  }, [targetSubject])

  async function createPreset(event) {
    event.preventDefault()
    if (!name.trim()) return
    const response = await fetch(`${API}/api/pomodoros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: user.id,
        name: name.trim(),
        subject: subject.trim() || 'General',
        topic: topic.trim(),
        focus_minutes: focus,
        break_minutes: rest,
        sub_tasks: subTasks,
      }),
    })
    if (response.ok) {
      setName('')
      setTopic('')
      setSubTasks([])
      setSubTaskDraft('')
      await onPresetsChange()
    }
  }

  async function deletePreset(presetId) {
    const response = await fetch(`${API}/api/pomodoros/${presetId}`, { method: 'DELETE' })
    if (response.ok) await onPresetsChange()
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal small-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading"><div><p>POMODORO</p><h2>Timer settings</h2></div><button onClick={onClose}>×</button></div>
        <div className="form-row"><label>Focus minutes<input type="number" min="1" value={focus} onChange={event => setFocus(Number(event.target.value))} /></label><label>Break minutes<input type="number" min="1" value={rest} onChange={event => setRest(Number(event.target.value))} /></label></div>
        <div className="preset-list">
          {presets.map(preset => (
            <div key={preset.id}>
              <span><strong>{preset.name}</strong><small>{preset.subject}{preset.topic ? ` · ${preset.topic}` : ''}</small></span>
              <button onClick={() => deletePreset(preset.id)} aria-label={`Delete ${preset.name}`}>×</button>
            </div>
          ))}
        </div>
        <form className="preset-form" onSubmit={createPreset}>
          <label>Preset name<input value={name} onChange={event => setName(event.target.value)} placeholder="Deep study" /></label>
          <div className="form-row">
            <label>
              Subject
              <input
                list="preset-subject-list"
                value={subject}
                onChange={event => setSubject(event.target.value)}
              />
              <datalist id="preset-subject-list">
                {subjects.map(sub => (
                  <option key={sub.id || sub.name} value={sub.name} />
                ))}
              </datalist>
            </label>
            <label>Topic<input value={topic} onChange={event => setTopic(event.target.value)} /></label>
          </div>
          <label>
            Small tasks
            <div className="subtask-add-row">
              <input
                value={subTaskDraft}
                onChange={event => setSubTaskDraft(event.target.value)}
                placeholder="Example: Solve 10 problems"
              />
              <button
                type="button"
                onClick={() => {
                  const value = subTaskDraft.trim()
                  if (!value) return
                  setSubTasks(current => [...current, value])
                  setSubTaskDraft('')
                }}
              >Add</button>
            </div>
          </label>
          {subTasks.length > 0 && (
            <div className="subtask-create-list">
              {subTasks.map((task, index) => (
                <span key={`${task}-${index}`}>
                  {task}
                  <button type="button" onClick={() => setSubTasks(current => current.filter((_, taskIndex) => taskIndex !== index))}>×</button>
                </span>
              ))}
            </div>
          )}
          <button className="primary-button" type="submit"><Plus size={15} /> Create Pomodoro</button>
        </form>
        <button className="primary-button" onClick={() => onSave(focus, rest)}>Save settings</button>
      </div>
    </div>
  )
}

export default App

