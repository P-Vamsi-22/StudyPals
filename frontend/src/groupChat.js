import { useEffect, useRef, useState } from 'react'

// Group chat data. Checks for new messages every few seconds while the chat is open,
// and every 30 seconds while it's closed (for the unread badge). Nothing is fetched
// while the tab is hidden.
const OPEN_POLL_MS = 4000
const CLOSED_POLL_MS = 30000

function readKey(userId) {
  return `studypals-chat-read-${userId}`
}

export function useGroupChat({ api, user, open }) {
  const [messages, setMessages] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [lastReadId, setLastReadId] = useState(0)
  const sinceRef = useRef(null)
  const busyRef = useRef(false)
  // First time on this device: start with nothing unread instead of the whole history.
  const firstVisitRef = useRef(false)

  function merge(incoming) {
    if (!incoming?.length) return
    setMessages(current => {
      const byId = new Map(current.map(message => [message.id, message]))
      incoming.forEach(message => byId.set(message.id, message))
      return [...byId.values()].sort((a, b) => a.id - b.id)
    })
  }

  async function poll() {
    if (busyRef.current || !user?.id) return
    busyRef.current = true
    try {
      const url = sinceRef.current
        ? `${api}/api/chat?since=${encodeURIComponent(sinceRef.current)}`
        : `${api}/api/chat?limit=200`
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Chat request failed (${response.status})`)
      const data = await response.json()
      merge(data.messages)
      if (firstVisitRef.current) {
        firstVisitRef.current = false
        const newest = Math.max(0, ...(data.messages || []).map(message => message.id))
        setLastReadId(newest)
        try {
          localStorage.setItem(readKey(user.id), String(newest))
        } catch {
          // Ignore: the badge just won't remember between visits.
        }
      }
      sinceRef.current = data.server_time
      setLoaded(true)
      setError('')
    } catch {
      setError('Can’t reach the server. Retrying…')
    } finally {
      busyRef.current = false
    }
  }

  useEffect(() => {
    if (!user?.id) return
    setMessages([])
    setLoaded(false)
    sinceRef.current = null
    try {
      const stored = localStorage.getItem(readKey(user.id))
      firstVisitRef.current = stored === null
      setLastReadId(Number(stored) || 0)
    } catch {
      setLastReadId(0)
    }
  }, [user?.id])

  useEffect(() => {
    if (!user?.id) return
    poll()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') poll()
    }, open ? OPEN_POLL_MS : CLOSED_POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [api, user?.id, open])

  const newestId = messages.length ? messages[messages.length - 1].id : 0

  // While the chat is open, everything in it counts as read.
  useEffect(() => {
    if (!open || !user?.id || newestId <= lastReadId) return
    setLastReadId(newestId)
    try {
      localStorage.setItem(readKey(user.id), String(newestId))
    } catch {
      // Ignore: the badge just won't remember between visits.
    }
  }, [open, newestId, lastReadId, user?.id])

  const unreadCount = messages.filter(message =>
    message.id > lastReadId && message.user_id !== user?.id && !message.deleted,
  ).length

  async function request(path, options) {
    const response = await fetch(`${api}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    })
    if (!response.ok) {
      let detail = `Request failed (${response.status})`
      try {
        detail = (await response.json()).detail || detail
      } catch {
        // keep the generic message
      }
      throw new Error(detail)
    }
    const saved = await response.json()
    merge([saved])
    return saved
  }

  return {
    messages,
    loaded,
    error,
    unreadCount,
    refresh: poll,
    send: text => request('/api/chat', { method: 'POST', body: JSON.stringify({ user_id: user.id, text }) }),
    postReport: report => request('/api/chat/report', { method: 'POST', body: JSON.stringify({ user_id: user.id, report }) }),
    react: (messageId, emoji) => request(`/api/chat/${messageId}/react`, { method: 'POST', body: JSON.stringify({ user_id: user.id, emoji }) }),
    remove: messageId => request(`/api/chat/${messageId}?user_id=${user.id}`, { method: 'DELETE' }),
  }
}
