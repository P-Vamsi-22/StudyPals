import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Flame,
  LayoutDashboard, ListChecks, LogOut, Plus, Settings, ArrowLeft,
  Timer, Trophy, Users, UserPlus, Zap, BookOpen, RefreshCw, MessageCircle, BellRing, ClipboardList, ChevronDown,
} from 'lucide-react'
import Syllabus from './Syllabus.jsx'
import { useFocusTimer } from './focusTimer.js'
import { AlertStatus, GoalPrompt, TimerControls, TimerFace, TimerSetup } from './FocusTimer.jsx'
import { useConfirm } from './ConfirmDialog.jsx'
import { useGroupChat } from './groupChat.js'
import { ChatPanel, ReportBody, reportDateLabel } from './ChatWidget.jsx'
import { DailyReportModal } from './DailyReportModal.jsx'
import './App.css'

const API = import.meta.env.VITE_API_URL || 'https://studypals-tx4y.onrender.com'

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// Old sessions were saved by a UTC server without a zone marker, so a bare time is UTC.
function parseTime(value) {
  if (!value) return null
  return new Date(/([zZ]|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`)
}

function sessionSeconds(item) {
  return item.seconds || (item.minutes || 0) * 60
}

// Seconds of a session that fall between two moments (a running session counts up to now).
function secondsBetween(item, from, to) {
  const start = parseTime(item.started_at)
  if (!start) return 0
  const end = item.ended_at ? parseTime(item.ended_at) : new Date()
  const overlap = Math.min(end.getTime(), to.getTime()) - Math.max(start.getTime(), from.getTime())
  return Math.max(0, Math.floor(overlap / 1000))
}

// Worked vs focused time. Every moment is counted once: if sessions overlap, the
// moment goes to the most specific one (Pomodoro > manual entry > clock-in).
// Worked = all of it; focused = the Pomodoro part.
function workKind(item) {
  if (item.mode === 'Pomodoro') return 'pomodoro'
  if (item.mode === 'Clock in') return 'clock'
  return 'other'
}

const KIND_PRIORITY = { pomodoro: 3, other: 2, clock: 1 }

function workSegments(items, from, to) {
  const spans = []
  items.forEach(item => {
    const start = parseTime(item.started_at)
    if (!start) return
    const end = item.ended_at ? parseTime(item.ended_at) : new Date()
    const a = Math.max(start.getTime(), from.getTime())
    const b = Math.min(end.getTime(), to.getTime())
    if (b > a) spans.push({ a, b, item, kind: workKind(item), order: spans.length })
  })
  // Sweep through start/end points in time order, keeping the sessions active at
  // each moment; each stretch goes to the most specific active session.
  const events = []
  spans.forEach(span => {
    events.push({ at: span.a, span, starts: true })
    events.push({ at: span.b, span, starts: false })
  })
  events.sort((x, y) => x.at - y.at)
  const active = new Set()
  const segments = []
  let index = 0
  while (index < events.length) {
    const at = events[index].at
    while (index < events.length && events[index].at === at) {
      const event = events[index]
      if (event.starts) active.add(event.span)
      else active.delete(event.span)
      index += 1
    }
    if (index >= events.length || !active.size) continue
    const next = events[index].at
    let best = null
    active.forEach(span => {
      if (!best || KIND_PRIORITY[span.kind] > KIND_PRIORITY[best.kind] ||
        (KIND_PRIORITY[span.kind] === KIND_PRIORITY[best.kind] && span.order < best.order)) best = span
    })
    segments.push({ start: at, end: next, seconds: (next - at) / 1000, item: best.item, kind: best.kind })
  }
  return segments
}

function workSummary(items, from, to) {
  const segments = workSegments(items, from, to)
  const worked = segments.reduce((total, segment) => total + segment.seconds, 0)
  const focused = segments
    .filter(segment => segment.kind === 'pomodoro')
    .reduce((total, segment) => total + segment.seconds, 0)
  return { worked: Math.floor(worked), focused: Math.floor(focused), segments }
}

function overlapSeconds(segment, from, to) {
  return Math.max(0, (Math.min(segment.end, to.getTime()) - Math.max(segment.start, from.getTime())) / 1000)
}

function dayBounds(dayKey) {
  const [year, month, day] = dayKey.split('-').map(Number)
  return [new Date(year, month - 1, day), new Date(year, month - 1, day + 1)]
}

// Normal loads fetch only recent sessions (fast and small however long the group
// uses the app). Older history is fetched only when a screen needs it.
const RECENT_DAYS = 90

function recentSinceKey() {
  // One extra day of slack for time zones.
  return new Date(Date.now() - (RECENT_DAYS + 1) * 86400000).toISOString().slice(0, 10)
}

function recentCutoffDayKey() {
  return localDateKey(new Date(Date.now() - RECENT_DAYS * 86400000))
}

// Combine session lists by id; later lists win (they hold the fresher copy).
function mergeSessions(...lists) {
  const byId = new Map()
  lists.forEach(list => (list || []).forEach(item => byId.set(item.id, item)))
  return [...byId.values()]
}

// A task or calendar event covers every day from its date to its end_date.
function isTaskOnDay(task, dayKey) {
  return task.date <= dayKey && (task.end_date || task.date) >= dayKey
}

// Daily reports use a "study day" that ends at 4 AM, so late-night study (and a
// report written after midnight) counts for the day you started, not the next one.
const STUDY_DAY_START_HOUR = 4

function studyDayKey(date = new Date()) {
  return localDateKey(new Date(date.getTime() - STUDY_DAY_START_HOUR * 60 * 60 * 1000))
}

function studyDayBounds(dayKey) {
  const [start, end] = dayBounds(dayKey)
  start.setHours(STUDY_DAY_START_HOUR)
  end.setHours(STUDY_DAY_START_HOUR)
  return [start, end]
}

function isReportTime(date = new Date()) {
  // Evening reminder window: 8 PM until the study day ends at 4 AM.
  return date.getHours() >= 20 || date.getHours() < STUDY_DAY_START_HOUR
}

function secondsOnDay(item, dayKey) {
  const [from, to] = dayBounds(dayKey)
  return secondsBetween(item, from, to)
}

// The open page lives in the address (#group, #group/3, #timer …) so a refresh
// reopens the same page and the browser's back button works.
const PAGES = ['Overview', 'Timer', 'Calendar', 'Syllabus', 'Group']

function readPageFromHash() {
  const [page = '', member = ''] = window.location.hash.replace(/^#\/?/, '').split('/')
  const match = PAGES.find(name => name.toLowerCase() === page.toLowerCase())
  return {
    page: match || 'Overview',
    memberId: match === 'Group' && Number(member) ? Number(member) : null,
  }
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
      localStorage.setItem('fivefold-login-at', String(Date.now()))
      localStorage.setItem('fivefold-google-token', response.credential)
      onLogin(user, response.credential)
    } catch (authError) {
      setError(authError.message)
    } finally {
      setIsSigningIn(false)
    }
  }

  return (
    <main className="login-page">
      <section className="login-art" aria-hidden="true">
        <div className="orbit orbit-one"><span></span></div>
        <div className="orbit orbit-two"><span></span></div>
        <div className="art-copy">
          <span>THE GROUP STUDY ROOM</span>
          <h2>Study smarter.<br />Together.</h2>
        </div>
      </section>
      <section className="login-panel">
        <div className="brand"><div className="brand-mark"><Zap size={18} fill="currentColor" /></div>STUDYPALS</div>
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

function FriendAvatar({ user: friend }) {
  return (
    <div className={typeof friend.avatar === 'string' && friend.avatar.startsWith('http') ? 'member-avatar photo' : 'member-avatar'}>
      {typeof friend.avatar === 'string' && friend.avatar.startsWith('http')
        ? <img src={friend.avatar} alt="" />
        : friend.avatar?.[0] || friend.name?.[0]
      }
    </div>
  )
}

function App() {
  const today = new Date()
  const todayKey = localDateKey(today)
  const [user, setUser] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('fivefold-user'))
      if (!saved) return null
      const loginTime = localStorage.getItem('fivefold-login-at')
      if (loginTime && Date.now() - Number(loginTime) > 3 * 24 * 60 * 60 * 1000) {
        localStorage.removeItem('fivefold-user')
        localStorage.removeItem('fivefold-login-at')
        return null
      }
      return saved
    } catch {
      return null
    }
  })
  const [authToken, setAuthToken] = useState(() => localStorage.getItem('fivefold-google-token') || '')
  const [users, setUsers] = useState([])
  const [sessions, setSessions] = useState([])
  const [liveTick, setLiveTick] = useState(0)
  const [liveRefreshing, setLiveRefreshing] = useState(false)
  const [liveUpdatedAt, setLiveUpdatedAt] = useState(null)
  const [tasks, setTasks] = useState([])
  const checklistTasks = useMemo(() => tasks.filter(task => !task.start_time && !task.end_time), [tasks])
  const calendarEvents = useMemo(() => tasks.filter(task => Boolean(task.start_time || task.end_time)), [tasks])
  const [activePage, setActivePage] = useState(() => readPageFromHash().page)
  const [clockSeconds, setClockSeconds] = useState(0)
  const [clockSession, setClockSession] = useState(null)
  const [notification, setNotification] = useState('')
  const [taskTitle, setTaskTitle] = useState('')
  const [calendarMonth, setCalendarMonth] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  )
  const [clockElapsedSeconds, setClockElapsedSeconds] = useState(0)
  const [pomodoros, setPomodoros] = useState([])
  const [subjects, setSubjects] = useState([])
  const [showSubjectModal, setShowSubjectModal] = useState(false)
  const [editingSubject, setEditingSubject] = useState(null)
  const [dashboardSubject, setDashboardSubject] = useState('ALL')
  const [selectedMemberId, setSelectedMemberId] = useState(() => readPageFromHash().memberId)
  const [memberPeriod, setMemberPeriod] = useState('Today')
  const [memberDate, setMemberDate] = useState(todayKey)
  const [showCalendarEvent, setShowCalendarEvent] = useState(false)
  const [calendarEventDate, setCalendarEventDate] = useState(todayKey)
  const [editingCalendarEvent, setEditingCalendarEvent] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const [reportOpen, setReportOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  // Work schedule on the Overview: 0 = the 7 days ending today, -1 = the 7 days before that, …
  const [weekOffset, setWeekOffset] = useState(0)
  const [myReports, setMyReports] = useState([])
  const [memberReports, setMemberReports] = useState([])
  const [ownHistory, setOwnHistory] = useState([])
  const [memberHistory, setMemberHistory] = useState({})
  const [workedTotals, setWorkedTotals] = useState({})
  const [friendsOpen, setFriendsOpen] = useState(false)
  const [friendEmail, setFriendEmail] = useState('')
  const [friendError, setFriendError] = useState('')
  const [friendRequests, setFriendRequests] = useState([])
  const [friends, setFriends] = useState([])
  const [sentRequests, setSentRequests] = useState([])
  const [reportsExpanded, setReportsExpanded] = useState(false)
  const chat = useGroupChat({ api: API, user, open: chatOpen })
  // After 8 PM, remind you if today's daily report isn't posted yet.
  const reportDayKey = studyDayKey(today)
  const reportPostedToday = chat.messages.some(message =>
    message.user_id === user?.id && message.kind === 'report' && !message.deleted && message.report?.date === reportDayKey,
  )
  const reportReminder = Boolean(user) && chat.loaded && !reportPostedToday && isReportTime(today)

  // Sessions: the first load fetches the recent window (90 days); later refreshes
  // fetch only what changed in the last 2 days and merge it in, so a refresh stays
  // tiny however big the group's history gets.
  const sessionsLoadedRef = useRef(false)
  async function loadSessions() {
    const full = !sessionsLoadedRef.current
    const since = full ? recentSinceKey() : new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)
    const response = await fetch(`${API}/api/sessions?since=${since}`)
    if (!response.ok) return false
    const rows = await response.json()
    if (full) {
      setSessions(rows)
      sessionsLoadedRef.current = true
    } else {
      setSessions(current => mergeSessions(current, rows))
    }
    return true
  }

  async function refreshData() {
    if (!user?.id) return
    try {
      const [usersRes, , tasksRes, pomodorosRes, subjectsRes, totalsRes] = await Promise.allSettled([
        fetch(`${API}/api/users?user_id=${user.id}`),
        loadSessions(),
        fetch(`${API}/api/tasks`),
        fetch(`${API}/api/pomodoros`),
        fetch(`${API}/api/subjects`),
        fetch(`${API}/api/stats/worked?user_id=${user.id}`),
      ])
      if (totalsRes.status === 'fulfilled' && totalsRes.value.ok) {
        setWorkedTotals(await totalsRes.value.json())
      }
      if (usersRes.status === 'fulfilled' && usersRes.value.ok) {
        const liveUsers = await usersRes.value.json()
        setUsers(liveUsers)
        setUser(current => {
          if (!current) return current
          return liveUsers.find(member => member.id === current.id) || current
        })
      }
      if (tasksRes.status === 'fulfilled' && tasksRes.value.ok) {
        setTasks(await tasksRes.value.json())
      }
      if (pomodorosRes.status === 'fulfilled' && pomodorosRes.value.ok) {
        const presets = await pomodorosRes.value.json()
        setPomodoros(presets)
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

  async function deleteSubject(subjectId, subjectName = 'this subject') {
    const ok = await confirm({
      title: `Delete ${subjectName}?`,
      message: 'It will be removed from your subject list. Your past Pomodoros and worked time stay in your history.',
      confirmLabel: 'Delete subject',
      danger: true,
    })
    if (!ok) return
    const res = await fetch(`${API}/api/subjects/${subjectId}`, { method: 'DELETE' })
    if (res.ok) await refreshData()
  }

  useEffect(() => {
    refreshData().catch(() => { })
  }, [user?.id])

  useEffect(() => {
    const hash = `#${activePage.toLowerCase()}${activePage === 'Group' && selectedMemberId ? `/${selectedMemberId}` : ''}`
    if (window.location.hash === hash) return
    if (window.location.hash) window.history.pushState(null, '', hash)
    else window.history.replaceState(null, '', hash)
  }, [activePage, selectedMemberId])

  useEffect(() => {
    const onBackForward = () => {
      const { page, memberId } = readPageFromHash()
      setActivePage(page)
      setSelectedMemberId(memberId)
    }
    window.addEventListener('popstate', onBackForward)
    return () => window.removeEventListener('popstate', onBackForward)
  }, [])

  // Fetch the latest members and sessions on demand (refresh button on Tracked time),
  // so you can see someone's time while they're still clocked in.
  async function refreshLive() {
    setLiveRefreshing(true)
    try {
      const [usersRes, sessionsOk, totalsRes] = await Promise.all([
        fetch(`${API}/api/users?user_id=${user.id}`),
        loadSessions(),
        fetch(`${API}/api/stats/worked?user_id=${user.id}`),
      ])
      if (usersRes.ok) setUsers(await usersRes.json())
      if (totalsRes.ok) setWorkedTotals(await totalsRes.json())
      await refreshFriendLists()
      if (usersRes.ok && sessionsOk) setLiveUpdatedAt(new Date())
    } catch (error) {
      console.error('Live refresh failed', error)
    } finally {
      setLiveRefreshing(false)
    }
  }

  async function refreshFriendLists() {
    if (!user) return
    const [requestsRes, friendsRes, sentRes] = await Promise.all([
      fetch(`${API}/api/friends/requests?user_id=${user.id}`),
      fetch(`${API}/api/friends?user_id=${user.id}`),
      fetch(`${API}/api/friends/sent?user_id=${user.id}`),
    ])
    if (requestsRes.ok) setFriendRequests(await requestsRes.json())
    if (friendsRes.ok) setFriends(await friendsRes.json())
    if (sentRes.ok) setSentRequests(await sentRes.json())
  }

  async function refreshFriendDashboard() {
    await Promise.all([refreshData(), refreshFriendLists()])
  }

  async function sendFriendRequest(event) {
    event.preventDefault()
    setFriendError('')
    const response = await fetch(`${API}/api/friends/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: user.id, target_email: friendEmail.trim() }),
    })
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}))
      setFriendError(detail.detail || 'Could not send friend request.')
      return
    }
    setFriendEmail('')
    setFriendError('Request sent.')
    await refreshFriendLists()
  }

  async function respondToFriendRequest(requestId, action) {
    const response = await fetch(`${API}/api/friends/requests/${requestId}/${action}?user_id=${user.id}`, { method: 'POST' })
    if (response.ok) await refreshFriendDashboard()
  }

  async function removeFriend(friendshipId) {
    const response = await fetch(`${API}/api/friends/${friendshipId}?user_id=${user.id}`, { method: 'DELETE' })
    if (response.ok) await refreshFriendDashboard()
  }

  useEffect(() => {
    refreshFriendLists().catch(() => {})
  }, [user?.id])

  // Also fetch when you come back to the tab, and redraw running sessions every
  // minute (no server call) so a clocked-in member's time keeps growing on screen.
  useEffect(() => {
    if (!user) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshLive()
    }
    const tick = window.setInterval(() => setLiveTick(value => value + 1), 60 * 1000)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [user?.id])

  function activeClockSession(memberId) {
    return sessions.find(item => item.user_id === memberId && item.ended_at == null) || null
  }

  useEffect(() => {
    if (activePage !== 'Calendar') return
    fetch(`${API}/api/tasks`)
      .then(response => response.ok ? response.json() : null)
      .then(data => data && setTasks(data))
      .catch(() => { })
  }, [activePage])

  useEffect(() => {
    if (!user) return
    const active = sessions.find(item => item.user_id === user.id && item.ended_at == null)
    if (active) {
      if (clockSession?.id !== active.id) {
        setClockSession(active)
      }
    } else if (clockSession) {
      setClockSession(null)
    }
    // Recomputed every second from the saved times, so it rolls over to 0 at local
    // midnight and stays right after a refresh.
    const update = () => {
      const dayKey = localDateKey(new Date())
      setClockSeconds(sessions
        .filter(item => item.user_id === user.id && item.mode === 'Clock in' && item.ended_at)
        .reduce((total, item) => total + secondsOnDay(item, dayKey), 0))
      setClockElapsedSeconds(active ? secondsOnDay(active, dayKey) : 0)
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [sessions, user])

  // Overview checklist: your own tasks for today, plus unfinished ones from earlier
  // days (carried over so they don't get lost).
  const myChecklist = useMemo(() => checklistTasks.filter(task =>
    task.user_id === user?.id &&
    (isTaskOnDay(task, todayKey) || (!task.done && (task.end_date || task.date) < todayKey)),
  ), [checklistTasks, user?.id, todayKey])

  const mySessions = useMemo(
    () => (user ? sessions.filter(item => item.user_id === user.id) : []),
    [sessions, user?.id],
  )
  const todayMinutes = workSummary(mySessions, ...dayBounds(todayKey)).worked / 60

  // Your own full history, fetched once when the app opens, for all-time totals.
  useEffect(() => {
    if (!user?.id) return
    let cancelled = false
    fetch(`${API}/api/sessions?user_id=${user.id}`)
      .then(response => (response.ok ? response.json() : []))
      .then(rows => {
        if (!cancelled) setOwnHistory(rows)
      })
      .catch(() => { })
    return () => {
      cancelled = true
    }
  }, [user?.id])
  const myAllSessions = useMemo(() => mergeSessions(ownHistory, mySessions), [ownHistory, mySessions])

  const focusTimer = useFocusTimer({
    api: API,
    user,
    clockSession,
    clockIn,
    onSessionsChanged: () => refreshData(),
    notify: message => {
      setNotification(message)
      window.setTimeout(() => setNotification(''), 6000)
    },
  })

  // Focus (Pomodoro) time per subject and topic, for the Timer page.
  const focusBySubject = useMemo(() => {
    const [dayStart, dayEnd] = dayBounds(todayKey)
    const weekStart = new Date(dayStart)
    weekStart.setDate(weekStart.getDate() - 6)
    const result = {}
    myAllSessions.forEach(item => {
      if (item.mode !== 'Pomodoro') return
      const subject = (item.subject || 'General').trim()
      const key = subject.toLowerCase()
      if (!result[key]) result[key] = { today: 0, week: 0, count: 0, topics: {} }
      const entry = result[key]
      const seconds = sessionSeconds(item)
      const start = parseTime(item.started_at)
      entry.count += 1
      entry.today += secondsBetween(item, dayStart, dayEnd)
      entry.week += secondsBetween(item, weekStart, dayEnd)
      const topic = (item.topic || '').trim()
      if (topic && !['focus', 'pomodoro focus'].includes(topic.toLowerCase())) {
        const topicKey = topic.toLowerCase()
        if (!entry.topics[topicKey]) entry.topics[topicKey] = { name: topic, seconds: 0, count: 0, last: 0 }
        entry.topics[topicKey].seconds += seconds
        entry.topics[topicKey].count += 1
        entry.topics[topicKey].last = Math.max(entry.topics[topicKey].last, start ? start.getTime() : 0)
      }
    })
    return result
  }, [myAllSessions, todayKey])

  // Today's numbers for the daily report, from your sessions and checklist.
  function buildDailyReport(dateKey) {
    const [from, to] = studyDayBounds(dateKey)
    const summary = workSummary(mySessions, from, to)
    const pomodoroSessions = mySessions.filter(item => item.mode === 'Pomodoro' && secondsBetween(item, from, to) > 0)
    const topicMap = {}
    pomodoroSessions.forEach(item => {
      const topic = (item.topic || '').trim()
      const name = topic && !['focus', 'pomodoro focus'].includes(topic.toLowerCase()) ? topic : (item.subject || 'General')
      const key = name.toLowerCase()
      if (!topicMap[key]) topicMap[key] = { name, subject: item.subject || 'General', seconds: 0 }
      topicMap[key].seconds += secondsBetween(item, from, to)
    })
    const goals = {}
    pomodoroSessions.filter(item => item.goal).forEach(item => {
      const key = item.goal.trim().toLowerCase()
      goals[key] = Boolean(goals[key] || item.goal_done)
    })
    const dayTasks = checklistTasks.filter(task =>
      task.user_id === user?.id && task.date <= dateKey && (task.end_date || task.date) >= dateKey,
    )
    return {
      worked: summary.worked,
      focused: summary.focused,
      pomodoros: pomodoroSessions.length,
      topics: Object.values(topicMap)
        .map(topic => ({ ...topic, seconds: Math.round(topic.seconds) }))
        .sort((a, b) => b.seconds - a.seconds)
        .slice(0, 5),
      goals: { done: Object.values(goals).filter(Boolean).length, total: Object.keys(goals).length },
      tasks: { done: dayTasks.filter(task => task.done).length, total: dayTasks.length },
    }
  }

  // Recent topics for a subject: from your Pomodoros, plus topics of old presets.
  function recentTopics(subject) {
    const key = (subject || 'General').trim().toLowerCase()
    const fromSessions = Object.values(focusBySubject[key]?.topics || {})
      .sort((a, b) => b.last - a.last)
      .map(topic => topic.name)
    const fromPresets = pomodoros
      .filter(preset => preset.user_id === user?.id && (preset.subject || 'General').trim().toLowerCase() === key)
      .map(preset => (preset.topic || preset.name || '').trim())
      .filter(Boolean)
    const seen = new Set()
    return [...fromSessions, ...fromPresets].filter(topic => {
      const topicKey = topic.toLowerCase()
      if (seen.has(topicKey)) return false
      seen.add(topicKey)
      return true
    }).slice(0, 8)
  }

  const weekSessions = useMemo(() => {
    const start = new Date(today)
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - 6)
    return mySessions.filter(item => parseTime(item.started_at) >= start)
  }, [mySessions])

  // Per subject, counting each moment once (see workSegments): clock-in time that
  // isn't inside a Pomodoro shows as General.
  const subjectStats = useMemo(() => {
    const stats = {}
    const ensure = name => {
      if (!stats[name]) {
        stats[name] = {
          totalMinutes: 0,
          todayMinutes: 0,
          weekMinutes: 0,
          sessionCount: 0,
          topics: {},
          kinds: {},
        }
      }
      return stats[name]
    }
    myAllSessions.forEach(session => {
      ensure((session.subject || 'General').trim()).sessionCount += 1
    })
    const [dayStart, dayEnd] = dayBounds(todayKey)
    const weekAgo = new Date(dayStart)
    weekAgo.setDate(weekAgo.getDate() - 6)
    workSegments(myAllSessions, new Date(0), new Date()).forEach(segment => {
      const session = segment.item
      const entry = ensure((session.subject || 'General').trim())
      const mins = segment.seconds / 60
      entry.totalMinutes += mins
      entry.todayMinutes += overlapSeconds(segment, dayStart, dayEnd) / 60
      entry.weekMinutes += overlapSeconds(segment, weekAgo, dayEnd) / 60

      const topicName = (session.topic || 'General study').trim()
      entry.topics[topicName] = (entry.topics[topicName] || 0) + mins

      const kindName = (session.mode || 'Pomodoro').trim()
      entry.kinds[kindName] = (entry.kinds[kindName] || 0) + mins
    })
    return stats
  }, [myAllSessions, todayKey, liveTick])

  const subjectData = useMemo(() => {
    const totals = {}
    weekSessions.forEach(item => {
      totals[item.subject] = (totals[item.subject] || 0) + item.minutes
    })
    return Object.entries(totals)
      .map(([name, minutes]) => ({ name, hours: (minutes / 60).toFixed(1) }))
      .sort((a, b) => b.hours - a.hours)
  }, [weekSessions])

  // The Clock in/out button locks for 3 seconds after a click (longer if the server
  // is slow), so a double click can't clock you in and straight back out.
  const CLOCK_BUTTON_LOCK_MS = 3000
  const clockLockRef = useRef(false)
  const [clockLocked, setClockLocked] = useState(false)
  const [clockPending, setClockPending] = useState(null) // 'in' | 'out' while the request runs

  async function handleClockButton() {
    if (clockLockRef.current) return
    clockLockRef.current = true
    setClockLocked(true)
    const action = clockSession ? 'out' : 'in'
    setClockPending(action)
    const clickedAt = Date.now()
    try {
      await (action === 'out' ? clockOut() : clockIn())
    } finally {
      setClockPending(null)
      window.setTimeout(() => {
        clockLockRef.current = false
        setClockLocked(false)
      }, Math.max(0, CLOCK_BUTTON_LOCK_MS - (Date.now() - clickedAt)))
    }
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
        await refreshData()
        // Evening clock-out: suggest the daily report if you haven't posted one today.
        const hour = new Date().getHours()
        if (hour >= 18 || hour < STUDY_DAY_START_HOUR) openDailyReport({ onlyIfMissing: true })
      }
    } catch (error) {
      console.error('Clock-out failed', error)
    }
  }

  useEffect(() => {
    if (!reportReminder || !user) return
    const key = `studypals-report-reminded-${user.id}-${reportDayKey}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch {
      // ignore: worst case you see the reminder again
    }
    const message = 'It’s past 8 PM: time to post your daily report.'
    setNotification(message)
    window.setTimeout(() => setNotification(''), 8000)
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('StudyPals', { body: message })
      } catch {
        // some browsers only allow notifications from a service worker
      }
    }
  }, [reportReminder, reportDayKey, user?.id])

  async function loadReports(userId, limit = 14) {
    const response = await fetch(`${API}/api/reports?user_id=${userId}&limit=${limit}`)
    return response.ok ? response.json() : []
  }

  async function openDailyReport({ onlyIfMissing = false } = {}) {
    if (!user) return
    let reports = []
    try {
      reports = await loadReports(user.id, 5)
    } catch {
      reports = []
    }
    setMyReports(reports)
    const dayKeyNow = studyDayKey()
    if (onlyIfMissing && reports.some(item => item.report?.date === dayKeyNow)) return
    setReportOpen(true)
  }

  async function postDailyReport(report) {
    await chat.postReport(report)
    if (selectedMemberId === user?.id) {
      loadReports(user.id).then(setMemberReports).catch(() => { })
    }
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
    localStorage.removeItem('fivefold-login-at')
    localStorage.removeItem('fivefold-google-token')
    setAuthToken('')
    setUser(null)
  }

  const totalClockSeconds = clockSeconds + clockElapsedSeconds
  const clockTimeLabel = `${String(Math.floor(totalClockSeconds / 3600)).padStart(2, '0')}:${String(Math.floor((totalClockSeconds % 3600) / 60)).padStart(2, '0')}:${String(totalClockSeconds % 60).padStart(2, '0')}`
  const weekDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today)
    date.setDate(today.getDate() - 6 + index + weekOffset * 7)
    return date
  })
  const weekLabel = date => date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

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
      localDateKey(parseTime(item.started_at)) === todayKey
    )
    const seconds = completed.reduce((total, item) =>
      total + sessionSeconds(item), 0)
    const worked = todayMinutes * 60
    return {
      count: completed.length,
      minutes: Math.floor(seconds / 60),
      focusPercent: worked ? Math.min(100, Math.round((seconds / worked) * 100)) : 0,
    }
  }, [mySessions, todayKey, todayMinutes])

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

  function formatDuration(seconds) {
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    if (hours) return `${hours}h ${minutes}m`
    return `${minutes}m`
  }

  const selectedMember = users.find(member => member.id === selectedMemberId) || null
  // "All" or a date older than the recent window needs this member's older history.
  const needsMemberHistory = Boolean(selectedMember) &&
    (memberPeriod === 'All' || (memberPeriod === 'Date' && memberDate < recentCutoffDayKey()))
  // Your own page reuses the history already fetched when the app opened.
  const isOwnPage = selectedMember?.id === user?.id
  const olderHistory = isOwnPage ? ownHistory : memberHistory[selectedMember?.id]
  const memberHistoryLoading = needsMemberHistory && !olderHistory

  useEffect(() => {
    if (!needsMemberHistory || isOwnPage || memberHistory[selectedMember.id]) return
    const memberId = selectedMember.id
    fetch(`${API}/api/sessions?user_id=${memberId}`)
      .then(response => (response.ok ? response.json() : null))
      .then(rows => {
        if (rows) setMemberHistory(current => ({ ...current, [memberId]: rows }))
      })
      .catch(() => { })
  }, [needsMemberHistory, selectedMember?.id, isOwnPage])

  const memberSessionRange = useMemo(() => {
    if (!selectedMember) return []
    const [from, to] = memberRangeBounds()
    const recent = sessions.filter(item => item.user_id === selectedMember.id)
    const source = needsMemberHistory ? mergeSessions(olderHistory, recent) : recent
    return source
      .filter(item => secondsBetween(item, from, to) > 0)
      .sort((a, b) => parseTime(b.started_at) - parseTime(a.started_at))
  }, [sessions, selectedMember, memberPeriod, memberDate, liveTick, needsMemberHistory, olderHistory])

  function memberRangeBounds() {
    if (memberPeriod === 'Date') return dayBounds(memberDate)
    const now = new Date()
    const cutoff = new Date(now)
    if (memberPeriod === 'Today') cutoff.setHours(0, 0, 0, 0)
    if (memberPeriod === '7 days') cutoff.setDate(now.getDate() - 6)
    if (memberPeriod === '30 days') cutoff.setDate(now.getDate() - 29)
    if (memberPeriod === 'All') cutoff.setTime(0)
    return [cutoff, now]
  }

  useEffect(() => {
    if (!selectedMember?.id) {
      setMemberReports([])
      return
    }
    let cancelled = false
    loadReports(selectedMember.id)
      .then(reports => {
        if (!cancelled) setMemberReports(reports)
      })
      .catch(() => { })
    return () => {
      cancelled = true
    }
  }, [selectedMember?.id, liveTick])

  // Opening a member's page: fold the reports list and fetch fresh data, so their
  // time and status are current without waiting for a refresh.
  useEffect(() => {
    setReportsExpanded(false)
    if (selectedMember?.id) refreshLive()
  }, [selectedMember?.id])

  // All-time worked time per member for the Group cards (each moment counted once).
  // The server keeps everyone's all-time total of finished sessions; a running
  // clock-in is added here so the number keeps growing between refreshes.
  const memberWorkedTotals = useMemo(() => {
    const totals = {}
    users.forEach(member => {
      const recent = sessions.filter(item => item.user_id === member.id)
      const finished = recent.filter(item => item.ended_at)
      const serverTotal = workedTotals[member.id] ?? workedTotals[String(member.id)]
      let total = serverTotal ?? workSummary(finished, new Date(0), new Date()).worked
      const running = recent.filter(item => !item.ended_at)
      if (running.length) {
        // Only the stretch since the clock-in started changes; count it once.
        const from = new Date(Math.min(...running.map(item => parseTime(item.started_at).getTime())))
        const to = new Date()
        total += workSummary(recent, from, to).worked - workSummary(finished, from, to).worked
      }
      totals[member.id] = total
    })
    return totals
  }, [users, sessions, workedTotals, liveTick])

  const memberStats = useMemo(() => {
    if (!selectedMember) return null
    const memberSessions = memberSessionRange
    const [from, to] = memberRangeBounds()
    const summary = workSummary(memberSessions, from, to)
    const seconds = summary.worked
    const focused = summary.focused

    // Per subject: time (each moment once), sessions and Pomodoros. Sessions under
    // a minute (accidental clock-ins) don't count as a session.
    const subjectTotals = {}
    const ensureSubject = name => {
      if (!subjectTotals[name]) subjectTotals[name] = { name, seconds: 0, count: 0, pomodoros: 0 }
      return subjectTotals[name]
    }
    summary.segments.forEach(segment => {
      ensureSubject(segment.item.subject || 'General').seconds += segment.seconds
    })
    memberSessions.forEach(item => {
      const entry = ensureSubject(item.subject || 'General')
      if (secondsBetween(item, from, to) >= 60) entry.count += 1
      if (item.mode === 'Pomodoro') entry.pomodoros += 1
    })
    const subjects = Object.values(subjectTotals)
      .filter(subject => subject.seconds >= 1)
      .map(subject => ({ ...subject, seconds: Math.floor(subject.seconds) }))
      .sort((a, b) => b.seconds - a.seconds)
    const completedPomodoros = memberSessions.filter(item => item.mode === 'Pomodoro').length
    const sessionCount = subjects.reduce((total, subject) => total + subject.count, 0)

    // Activity chart: hour by hour for one day, day by day up to a month, else month by month.
    const buckets = []
    let activityTitle
    let xTitle
    if (memberPeriod === 'Today' || memberPeriod === 'Date') {
      activityTitle = 'Hour by hour'
      xTitle = 'Time of day'
      for (let hour = 0; hour < 24; hour += 1) {
        const start = new Date(from)
        start.setHours(hour, 0, 0, 0)
        const end = new Date(from)
        end.setHours(hour + 1, 0, 0, 0)
        const hourName = h => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`
        buckets.push({ from: start, to: end, label: hour % 3 === 0 ? hourName(hour) : '', title: `${hourName(hour)}–${hourName(hour + 1)}` })
      }
    } else if (memberPeriod === '7 days' || memberPeriod === '30 days') {
      activityTitle = 'Day by day'
      xTitle = 'Date'
      const day = new Date(from)
      day.setHours(0, 0, 0, 0)
      let index = 0
      while (day < to) {
        const end = new Date(day)
        end.setDate(end.getDate() + 1)
        const weekly = memberPeriod === '7 days'
        const showLabel = weekly || index % 5 === 0
        buckets.push({
          from: new Date(Math.max(day.getTime(), from.getTime())),
          to: end,
          label: showLabel ? (weekly ? day.toLocaleDateString(undefined, { weekday: 'short' }) : String(day.getDate())) : '',
          sub: showLabel ? (weekly ? String(day.getDate()) : day.toLocaleDateString(undefined, { month: 'short' })) : '',
          title: day.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
        })
        day.setDate(day.getDate() + 1)
        index += 1
      }
    } else {
      activityTitle = 'Month by month'
      xTitle = 'Month'
      const starts = memberSessions.map(item => parseTime(item.started_at)).filter(Boolean)
      const month = starts.length ? new Date(Math.min(...starts)) : new Date(to)
      month.setDate(1)
      month.setHours(0, 0, 0, 0)
      const earliest = new Date(to.getFullYear(), to.getMonth() - 11, 1)
      if (month < earliest) month.setTime(earliest.getTime())
      while (month < to) {
        const end = new Date(month.getFullYear(), month.getMonth() + 1, 1)
        buckets.push({
          from: new Date(month),
          to: end,
          label: month.toLocaleDateString(undefined, { month: 'short' }),
          sub: String(month.getFullYear()).slice(2),
          title: month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        })
        month.setTime(end.getTime())
      }
    }
    buckets.forEach(bucket => {
      bucket.clock = 0
      bucket.pomodoro = 0
      bucket.other = 0
      summary.segments.forEach(segment => {
        bucket[segment.kind] += overlapSeconds(segment, bucket.from, bucket.to)
      })
      bucket.total = bucket.clock + bucket.pomodoro + bucket.other
    })
    // Y axis: pick a round step (5m, 10m, … 12h) so there are at most 4 gridlines.
    const max = Math.max(0, ...buckets.map(bucket => bucket.total))
    const steps = [300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 432000]
    const step = steps.find(value => max / value <= 4) || steps[steps.length - 1]
    const axisMax = Math.max(step, Math.ceil(max / step) * step)
    const ticks = []
    for (let value = 0; value <= axisMax; value += step) ticks.push(value)
    const activity = { title: activityTitle, xTitle, buckets, max, axisMax, ticks }

    return { seconds, focused, subjects, completedPomodoros, sessionCount, activity }
  }, [memberSessionRange, selectedMember, memberPeriod, memberDate, liveTick])

  if (!user) return <GoogleLogin onLogin={(u, token) => { setUser(u); if (token) setAuthToken(token) }} />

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
          <button className="clock-button" onClick={handleClockButton} disabled={clockLocked} aria-busy={Boolean(clockPending)}>
            {clockPending === 'in' ? 'Clocking in…' : clockPending === 'out' ? 'Clocking out…' : clockSession ? 'Clock out' : 'Clock in'}
          </button>
        </div>
        <div className="profile-details">
          <strong>{user.name}</strong>
          <span>{todayMinutes ? `${(todayMinutes / 60).toFixed(1)} hrs today` : 'No work logged today'}</span>
        </div>
        <div className="panel-rule" />
        <div className="members-heading"><span>GROUP MEMBERS</span><span>{Math.max(0, users.length - 1)}</span></div>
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
          {users.length <= 1 && <p className="empty-copy">Add friends to see their study progress here!</p>}
        </div>
        <button className="settings-link" onClick={() => setFriendsOpen(true)}><UserPlus size={16} /> Friends{friendRequests.length > 0 ? ` (${friendRequests.length})` : ''}</button>
        <button className="settings-link" onClick={() => setActivePage('Timer')}><Settings size={16} /> Focus timer</button>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <nav>
            {PAGES.map(label => (
              <button key={label} className={activePage === label ? 'top-link active' : 'top-link'} onClick={() => setActivePage(label)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="topbar-actions">
            <button className="topbar-chat" onClick={() => setFriendsOpen(true)} title="Manage friends" aria-label="Manage friends">
              <UserPlus size={15} /><span>Friends</span>
              {friendRequests.length > 0 && <i className="nav-badge">{friendRequests.length > 99 ? '99+' : friendRequests.length}</i>}
            </button>
            <div className="topbar-xp" title="Your XP">
              <Zap size={14} fill="currentColor" />
              <strong>{user.xp || 0}</strong>
              <span>XP</span>
            </div>
            {/* Chat opens as a movable window over whatever page you're on. */}
            <button
              className={chatOpen ? 'topbar-chat open' : 'topbar-chat'}
              title={chatOpen ? 'Close chat' : 'Group chat'}
              aria-expanded={chatOpen}
              onClick={() => setChatOpen(value => !value)}
            >
              <MessageCircle size={15} />
              <span>Chat</span>
              {chat.unreadCount > 0 && !chatOpen && (
                <i className="nav-badge">{chat.unreadCount > 99 ? '99+' : chat.unreadCount}</i>
              )}
              {reportReminder && (
                <i className="report-reminder-dot" title="Today’s daily report isn’t posted yet" aria-label="Daily report reminder">
                  <BellRing size={10} />
                </i>
              )}
            </button>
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
                    <span>
                      {weekLabel(weekDates[0])} – {weekLabel(weekDates[6])}
                      {weekOffset !== 0 && (
                        <button type="button" className="schedule-today" onClick={() => setWeekOffset(0)}>Back to this week</button>
                      )}
                    </span>
                  </div>
                </div>
                <div className="today-hours">
                  <strong>{(todayMinutes / 60).toFixed(1)}h</strong>
                  <span>worked today</span>
                </div>
                <div className="schedule-arrows">
                  <button type="button" onClick={() => setWeekOffset(offset => offset - 1)} title="Previous week" aria-label="Previous week">
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekOffset(offset => Math.min(0, offset + 1))}
                    disabled={weekOffset === 0}
                    title={weekOffset === 0 ? 'This is the latest week' : 'Next week'}
                    aria-label="Next week"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
              <div className="week-strip">
                {weekDates.map((date, index) => {
                  const key = localDateKey(date)
                  const minutes = workSummary(mySessions, ...dayBounds(key)).worked / 60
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
                <div className="card-heading">
                  <div><p>POMODORO</p><h2>{focusTimer.run ? (focusTimer.run.mode === 'Focus' ? 'Focusing' : 'On a break') : 'Focus timer'}</h2></div>
                  <button onClick={() => setActivePage('Timer')} title="Set up on the Timer page"><Settings size={15} /></button>
                </div>
                <TimerFace timer={focusTimer} tone="light" size="small" />
                <p className="timer-card-plan">
                  {(focusTimer.run?.plan || focusTimer.plan).subject}
                  {(focusTimer.run?.plan || focusTimer.plan).topic ? ` · ${(focusTimer.run?.plan || focusTimer.plan).topic}` : ''}
                </p>
                <TimerControls timer={focusTimer} compact />
                <GoalPrompt timer={focusTimer} />
              </section>


              <section className="content-card checklist-card">
                <div className="card-heading"><div><p>CHECKLIST</p><h2>Today’s tasks</h2></div><span>{myChecklist.filter(task => task.done).length}/{myChecklist.length}</span></div>
                <form className="task-form" onSubmit={addChecklist}>
                  <input value={taskTitle} onChange={event => setTaskTitle(event.target.value)} placeholder="Add a task" />
                  <button><Plus size={15} /></button>
                </form>
                <div className="task-list">
                  {myChecklist.map(task => (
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
                        {(task.end_date || task.date) < todayKey && (
                          <small className="task-carried">from {new Date(`${task.date}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</small>
                        )}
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
                  {!myChecklist.length && <p className="empty-state">No tasks planned.</p>}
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
                      <h2>Pomodoro</h2>
                    </div>
                  </header>
                  <div className="pomodoro-stats">
                    <div><span>Pomodoros today</span><strong>{pomodoroStats.count}</strong></div>
                    <div><span>Focused today</span><strong>{formatDuration(pomodoroStats.minutes * 60)}</strong></div>
                    <div><span>Focus share of worked time</span><strong>{pomodoroStats.focusPercent}<small>%</small></strong></div>
                  </div>
                  <div className="timer-workspace-grid">
                    <section className="active-pomodoro">
                      <p className="eyebrow">{focusTimer.run ? (focusTimer.run.mode === 'Focus' ? 'FOCUSING ON' : 'BREAK') : 'READY TO FOCUS'}</p>
                      <h3>{(focusTimer.run?.plan || focusTimer.plan).topic || (focusTimer.run?.plan || focusTimer.plan).subject}</h3>
                      <span>
                        {(focusTimer.run?.plan || focusTimer.plan).topic ? (focusTimer.run?.plan || focusTimer.plan).subject : 'Add a topic to track it separately'}
                      </span>
                      <TimerFace timer={focusTimer} />
                      {(focusTimer.run?.plan || focusTimer.plan).goal && (
                        <p className="focus-goal-line">Goal: {(focusTimer.run?.plan || focusTimer.plan).goal}</p>
                      )}
                      <TimerControls timer={focusTimer} />
                      {!focusTimer.run && !clockSession && (
                        <p className="focus-plan-line">Starting will also clock you in.</p>
                      )}
                      <AlertStatus timer={focusTimer} />
                      <GoalPrompt timer={focusTimer} />
                    </section>

                    <div className="timer-right-column">
                      <TimerSetup
                        timer={focusTimer}
                        subjectNames={subjectGroups.map(group => group.name)}
                        deletableSubjects={Object.fromEntries(subjectGroups.filter(group => group.id).map(group => [group.name, group.id]))}
                        onDeleteSubject={(id, name) => deleteSubject(id, name)}
                        recentTopics={recentTopics}
                        onNewSubject={() => {
                          setEditingSubject(null)
                          setShowSubjectModal(true)
                        }}
                      />

                    </div>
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
                            const memberSeconds = memberWorkedTotals[member.id] || 0
                            const isIn = Boolean(activeClockSession(member.id))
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
                                  <strong><i className={`presence-dot ${isIn ? 'in' : 'out'}`} title={isIn ? 'Clocked in' : 'Clocked out'} />{member.name}</strong>
                                  <span>{member.streak ? `${member.streak} day streak` : 'No streak yet'}</span>
                                </div>
                                <div className="group-member-stats">
                                  <span><strong>{formatDuration(memberSeconds)}</strong> worked</span>
                                  <span><strong>{member.xp || 0}</strong> XP</span>
                                </div>
                              </button>
                            )
                          })}
                          {users.length <= 1 && (
                            <p className="empty-state">Add friends to see their study progress here!</p>
                          )}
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
                              {(() => {
                                const active = activeClockSession(selectedMember.id)
                                return (
                                  <span className={`presence-label ${active ? 'in' : 'out'}`}>
                                    <i className={`presence-dot ${active ? 'in' : 'out'}`} />
                                    {active
                                      ? `Clocked in since ${parseTime(active.started_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                                      : 'Clocked out'}
                                  </span>
                                )
                              })()}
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
                                  // Picking the same date again doesn't fire onChange, so switch on focus too.
                                  onFocus={() => setMemberPeriod('Date')}
                                  title="Filter by specific date"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="member-stat-grid">
                            <div className="tracked-stat">
                              <span>
                                Worked
                                <button
                                  className="stat-refresh"
                                  onClick={refreshLive}
                                  disabled={liveRefreshing}
                                  title="Refresh to see live time"
                                  aria-label="Refresh tracked time"
                                >
                                  <RefreshCw size={11} className={liveRefreshing ? 'spinning' : ''} />
                                </button>
                              </span>
                              <strong>{formatDuration(memberStats?.seconds || 0)}</strong>
                              <small>
                                {liveRefreshing || memberHistoryLoading
                                  ? 'Updating…'
                                  : liveUpdatedAt
                                    ? `Updated ${liveUpdatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                                    : 'Tap ↻ for live time'}
                              </small>
                            </div>
                            <div className="tracked-stat">
                              <span>Focused</span>
                              <strong>{formatDuration(memberStats?.focused || 0)}</strong>
                              <small>
                                {memberStats?.seconds
                                  ? `${Math.round((memberStats.focused / memberStats.seconds) * 100)}% of worked time`
                                  : 'Pomodoro time'}
                              </small>
                            </div>
                            <div><span>Pomodoros</span><strong>{memberStats?.completedPomodoros || 0}</strong></div>
                            <div><span>XP</span><strong>{selectedMember.xp || 0}</strong></div>
                          </div>

                          {/* Daily reports: one slim line with the latest; expands to the full list. */}
                          {memberReports.length > 0 && (() => {
                            const latest = memberReports[0].report || {}
                            const summary = latest.notes || latest.plan || `${Math.round((latest.worked || 0) / 360) / 10}h worked`
                            return (
                              <section className={reportsExpanded ? 'member-report-strip open' : 'member-report-strip'}>
                                <button type="button" className="report-strip-toggle" onClick={() => setReportsExpanded(value => !value)} aria-expanded={reportsExpanded}>
                                  <ClipboardList size={14} />
                                  <b>Latest report</b>
                                  <span className="strip-date">{reportDateLabel(latest.date)}</span>
                                  <span className="strip-summary">{summary}</span>
                                  <span className="strip-action">
                                    {reportsExpanded ? 'Hide' : memberReports.length > 1 ? `Show all ${memberReports.length}` : 'Show'}
                                    <ChevronDown size={13} />
                                  </span>
                                </button>
                                {reportsExpanded && (
                                  <div className="member-reports">
                                    {memberReports.map(item => (
                                      <article className="member-report" key={item.id}>
                                        <header>{reportDateLabel(item.report?.date)}</header>
                                        <ReportBody report={item.report} />
                                      </article>
                                    ))}
                                  </div>
                                )}
                              </section>
                            )
                          })()}

                          <div className="member-detail-grid">
                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">SUBJECTS</p><h3>Time by subject</h3></div>
                              {memberStats?.subjects.length ? memberStats.subjects.map(subject => (
                                <div className="member-subject-row member-work-row" key={subject.name}>
                                  <strong>{subject.name}<small>{subject.count} {subject.count === 1 ? 'session' : 'sessions'}{subject.pomodoros ? ` · ${subject.pomodoros} Pomodoro` : ''}</small></strong>
                                  <span>{formatDuration(subject.seconds)}</span>
                                  <div><span style={{ width: `${memberStats.seconds ? Math.max(5, subject.seconds / memberStats.seconds * 100) : 0}%` }} /></div>
                                </div>
                              )) : <p className="empty-state">No sessions in this period.</p>}
                            </section>

                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">ACTIVITY</p><h3>{memberStats?.activity.title}</h3></div>
                              <div className="activity-legend">
                                <span><i className="seg-pomodoro" />Focused (Pomodoro)</span>
                                <span><i className="seg-clock" />Worked</span>
                                {memberStats?.activity.buckets.some(bucket => bucket.other > 0) && (
                                  <span><i className="seg-other" />Manual entry</span>
                                )}
                              </div>
                              {memberStats?.activity.max ? (
                                <div className="activity-figure">
                                  <span className="activity-y-title">Time worked</span>
                                  <div className="activity-body">
                                    <div className="activity-y-axis">
                                      {memberStats.activity.ticks.map(value => (
                                        <span key={value} style={{ bottom: `${value / memberStats.activity.axisMax * 100}%` }}>
                                          {value ? formatDuration(value).replace(' 0m', '') : '0'}
                                        </span>
                                      ))}
                                    </div>
                                    <div className="activity-plot">
                                      <div className="activity-grid">
                                        {memberStats.activity.ticks.map(value => (
                                          <i key={value} style={{ bottom: `${value / memberStats.activity.axisMax * 100}%` }} />
                                        ))}
                                      </div>
                                      <div className="activity-chart">
                                        {memberStats.activity.buckets.map(bucket => (
                                          <div className="activity-col" key={bucket.from.getTime()} title={`${bucket.title}: ${formatDuration(bucket.total)} worked${bucket.pomodoro ? `, ${formatDuration(bucket.pomodoro)} focused` : ''}`}>
                                            <div className="activity-stack">
                                              {['clock', 'pomodoro', 'other'].map(kind => bucket[kind] > 0 && (
                                                <span key={kind} className={`seg-${kind}`} style={{ height: `${bucket[kind] / memberStats.activity.axisMax * 100}%` }} />
                                              ))}
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                      <div className="activity-x-axis">
                                        {memberStats.activity.buckets.map(bucket => (
                                          <small key={bucket.from.getTime()}><span>{bucket.label}</span>{bucket.sub ? <span className="activity-x-sub">{bucket.sub}</span> : null}</small>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="activity-x-title">{memberStats.activity.xTitle}</span>
                                </div>
                              ) : <p className="empty-state">No sessions in this period.</p>}
                            </section>

                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">CHECKLIST</p><h3>Today’s tasks</h3></div>
                              {(() => {
                                // Only this member's checklist for today; today's calendar events are listed
                                // underneath with their time so they aren't mistaken for tasks.
                                const todaysTasks = checklistTasks.filter(task => task.user_id === selectedMember.id && isTaskOnDay(task, todayKey))
                                const todaysEvents = calendarEvents.filter(task => task.user_id === selectedMember.id && isTaskOnDay(task, todayKey))
                                if (!todaysTasks.length && !todaysEvents.length) return <p className="empty-state">No tasks for today.</p>
                                return (
                                  <>
                                    {todaysTasks.map(task => (
                                      <div className={task.done ? 'member-task done' : 'member-task'} key={task.id}>
                                        <span>{task.done ? '✓' : ''}</span>
                                        <strong>{task.title}</strong>
                                      </div>
                                    ))}
                                    {todaysEvents.map(event => (
                                      <div className="member-task member-event" key={event.id}>
                                        <span>•</span>
                                        <strong>{event.title}</strong>
                                        <small>{event.start_time === 'All day' ? 'All day' : [event.start_time, event.end_time].filter(Boolean).join('–') || 'Event'}</small>
                                      </div>
                                    ))}
                                  </>
                                )
                              })()}
                            </section>

                            <section className="member-panel">
                              <div className="member-panel-heading"><p className="eyebrow">POMODOROS</p><h3>Focus topics</h3></div>
                              {(() => {
                                const topics = {}
                                memberSessionRange.filter(item => item.mode === 'Pomodoro').forEach(item => {
                                  const subject = item.subject || 'General'
                                  const topic = item.topic && !['focus', 'pomodoro focus'].includes(item.topic.toLowerCase()) ? item.topic : ''
                                  const key = `${subject}|${topic}`.toLowerCase()
                                  if (!topics[key]) topics[key] = { key, subject, topic, count: 0, seconds: 0, goals: 0, goalsDone: 0 }
                                  topics[key].count += 1
                                  topics[key].seconds += sessionSeconds(item)
                                  if (item.goal) {
                                    topics[key].goals += 1
                                    if (item.goal_done) topics[key].goalsDone += 1
                                  }
                                })
                                const list = Object.values(topics).sort((a, b) => b.seconds - a.seconds).slice(0, 8)
                                if (!list.length) return <p className="empty-state">No Pomodoros in this period.</p>
                                return list.map(entry => (
                                  <div className="member-pomodoro" key={entry.key}>
                                    <div>
                                      <strong>{entry.topic || entry.subject}</strong>
                                      <span>
                                        {entry.topic ? `${entry.subject} · ` : ''}{entry.count} Pomodoro{entry.count === 1 ? '' : 's'}
                                        {entry.goals ? ` · goals ${entry.goalsDone}/${entry.goals} done` : ''}
                                      </span>
                                    </div>
                                    <strong>{formatDuration(entry.seconds)}</strong>
                                  </div>
                                ))
                              })()}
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
  {confirmDialog}
  {friendsOpen && (
    <div className="modal-backdrop" onMouseDown={() => setFriendsOpen(false)}>
      <div className="modal friends-modal" onMouseDown={event => event.stopPropagation()}>
        <div className="modal-heading">
          <div><p>STUDY TOGETHER</p><h2>Friends</h2></div>
          <button onClick={() => setFriendsOpen(false)} aria-label="Close friends">×</button>
        </div>
        <section className="friends-section">
          <h3>Add Friend</h3>
          <form onSubmit={sendFriendRequest}>
            <label>Email address<input type="email" value={friendEmail} onChange={event => setFriendEmail(event.target.value)} placeholder="friend@example.com" required /></label>
            <button className="primary-button" type="submit">Send Request</button>
            {friendError && <p className="friends-feedback" role="status">{friendError}</p>}
          </form>
        </section>
        <section className="friends-section">
          <h3>Pending Requests <span>{friendRequests.length}</span></h3>
          {!friendRequests.length && <p className="empty-copy">No incoming requests.</p>}
          {friendRequests.map(request => (
            <div className="friend-row" key={request.id}>
              <FriendAvatar user={request.user} />
              <div><strong>{request.user.name}</strong><small>{request.user.email}</small></div>
              <button onClick={() => respondToFriendRequest(request.id, 'accept')}>Accept</button>
              <button className="friend-secondary" onClick={() => respondToFriendRequest(request.id, 'reject')}>Reject</button>
            </div>
          ))}
        </section>
        <section className="friends-section">
          <h3>Sent Requests <span>{sentRequests.length}</span></h3>
          {!sentRequests.length && <p className="empty-copy">No pending sent requests.</p>}
          {sentRequests.map(request => (
            <div className="friend-row" key={request.id}>
              <FriendAvatar user={request.user} />
              <div><strong>{request.user.name}</strong><small>{request.user.email}</small></div>
              <span className="friends-feedback">Pending</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  )}
  {chatOpen && (
    <ChatPanel
      chat={chat}
      user={user}
      users={users}
      api={API}
      authToken={authToken}
      onOpenReport={() => openDailyReport()}
      confirm={confirm}
      onClose={() => setChatOpen(false)}
      reportReminder={reportReminder}
    />
  )}
  {reportOpen && (() => {
    const dateKey = studyDayKey()
    const todays = myReports.find(item => item.report?.date === dateKey)
    const yesterdayPlan = myReports.find(item => item.report?.date < dateKey)?.report?.plan || ''
    return (
      <DailyReportModal
        dateKey={dateKey}
        stats={buildDailyReport(dateKey)}
        existing={todays?.report}
        yesterdayPlan={yesterdayPlan}
        onPost={postDailyReport}
        afterMidnight={new Date().getHours() < STUDY_DAY_START_HOUR}
        onClose={() => setReportOpen(false)}
      />
    )
  })()}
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

export default App

