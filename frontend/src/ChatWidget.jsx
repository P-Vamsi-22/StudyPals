import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bot, ClipboardList, GripHorizontal, Send, SmilePlus, Trash2, X } from 'lucide-react'

export const REACTIONS = ['👍', '🔥', '💪', '👏']

export function formatShortDuration(seconds = 0) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function toDate(value) {
  if (!value) return null
  return new Date(/([zZ]|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`)
}

function dayKeyOf(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function dayLabel(date) {
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (dayKeyOf(date) === dayKeyOf(today)) return 'Today'
  if (dayKeyOf(date) === dayKeyOf(yesterday)) return 'Yesterday'
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

export function reportDateLabel(dateKey) {
  if (!dateKey) return ''
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

export function Avatar({ person, size = 28 }) {
  const avatar = person?.avatar
  const initial = (typeof avatar === 'string' && !avatar.startsWith('http') && avatar[0]) || person?.name?.[0] || '?'
  return (
    <span className="chat-avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {typeof avatar === 'string' && avatar.startsWith('http') ? <img src={avatar} alt="" /> : initial.toUpperCase()}
    </span>
  )
}

// The numbers + notes of one daily report. Used in the chat and on member pages.
export function ReportBody({ report: raw }) {
  if (!raw || typeof raw !== 'object') return null
  // Be forgiving with missing numbers so a card never shows "NaN".
  const number = value => (Number.isFinite(Number(value)) ? Number(value) : 0)
  const report = { ...raw, worked: number(raw.worked), focused: number(raw.focused), pomodoros: number(raw.pomodoros) }
  const focusShare = report.worked ? Math.round((report.focused / report.worked) * 100) : 0
  const topics = (Array.isArray(report.topics) ? report.topics : []).slice(0, 3)
  return (
    <div className="report-body">
      <div className="report-stats">
        <div><span>Worked</span><strong>{formatShortDuration(report.worked)}</strong></div>
        <div><span>Focused</span><strong>{formatShortDuration(report.focused)}</strong><small>{focusShare}%</small></div>
        <div><span>Pomodoros</span><strong>{report.pomodoros || 0}</strong></div>
      </div>
      {topics.length > 0 && (
        <p className="report-line"><b>Topics</b> {topics.map(topic => `${topic.name} ${formatShortDuration(topic.seconds)}`).join(' · ')}</p>
      )}
      {(report.goals?.total > 0 || report.tasks?.total > 0) && (
        <p className="report-line">
          {report.goals?.total > 0 && <><b>Goals</b> {report.goals.done}/{report.goals.total} done</>}
          {report.goals?.total > 0 && report.tasks?.total > 0 && ' · '}
          {report.tasks?.total > 0 && <><b>Checklist</b> {report.tasks.done}/{report.tasks.total}</>}
        </p>
      )}
      {report.notes && <p className="report-text"><b>Did today</b>{report.notes}</p>}
      {report.plan && <p className="report-text"><b>Tomorrow</b>{report.plan}</p>}
    </div>
  )
}

function MessageItem({ message, author, mine, people, onReact, onDelete }) {
  const [picking, setPicking] = useState(false)
  const time = toDate(message.created_at)
  const reactions = Object.entries(message.reactions || {}).filter(([, ids]) => ids.length)

  if (message.deleted) {
    return (
      <div className={mine ? 'chat-row mine' : 'chat-row'}>
        <div className="chat-bubble deleted">Message deleted</div>
      </div>
    )
  }

  return (
    <div className={mine ? 'chat-row mine' : 'chat-row'}>
      {!mine && <Avatar person={author} />}
      <div className="chat-content">
        <div className="chat-meta">
          {!mine && <strong>{author?.name || 'Member'}</strong>}
          <span>{time ? time.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''}</span>
        </div>
        {message.kind === 'report' ? (
          <div className="chat-bubble report-card">
            <p className="report-title"><ClipboardList size={13} /> Daily report · {reportDateLabel(message.report?.date)}</p>
            <ReportBody report={message.report} />
          </div>
        ) : (
          <div className="chat-bubble">{message.text}</div>
        )}
        <div className="chat-reactions">
          {reactions.map(([emoji, ids]) => (
            <button
              type="button"
              key={emoji}
              className={people.me && ids.includes(people.me) ? 'reaction-chip active' : 'reaction-chip'}
              onClick={() => onReact(message.id, emoji)}
              title={ids.map(id => people.byId[id]?.name || 'Member').join(', ')}
            >
              {emoji} {ids.length}
            </button>
          ))}
          <span className="chat-actions">
            <button type="button" onClick={() => setPicking(value => !value)} aria-label="React" title="React"><SmilePlus size={13} /></button>
            {mine && <button type="button" onClick={() => onDelete(message.id)} aria-label="Delete message" title="Delete"><Trash2 size={12} /></button>}
          </span>
          {picking && (
            <span className="reaction-picker">
              {REACTIONS.map(emoji => (
                <button type="button" key={emoji} onClick={() => { setPicking(false); onReact(message.id, emoji) }}>{emoji}</button>
              ))}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

const POSITION_KEY = 'studypals-chat-position'

function readPosition() {
  try {
    return JSON.parse(localStorage.getItem(POSITION_KEY)) || null
  } catch {
    return null
  }
}

export function ChatPanel({ chat, user, users, api = '', authToken = '', onOpenReport, confirm, onClose, reportReminder = false }) {
  const panelRef = useRef(null)
  // Where you dragged the window to (null = its normal spot on the right).
  const [position, setPosition] = useState(readPosition)
  const [dragging, setDragging] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [chatTab, setChatTab] = useState('group')
  const [aiMessages, setAiMessages] = useState([])
  const [aiSending, setAiSending] = useState(false)
  const listRef = useRef(null)
  const stickToBottomRef = useRef(true)
  const byId = Object.fromEntries(users.map(person => [person.id, person]))
  const people = { byId, me: user?.id }
  const visible = chat.messages

  function onScroll() {
    const list = listRef.current
    if (!list) return
    stickToBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 60
  }

  // Stay at the bottom when new messages arrive, unless you've scrolled up to read.
  useLayoutEffect(() => {
    const list = listRef.current
    if (list && stickToBottomRef.current) list.scrollTop = list.scrollHeight
  }, [chatTab, visible.length, visible[visible.length - 1]?.updated_at, aiMessages.length])

  // Keep the window fully on screen.
  function clamp(x, y) {
    const panel = panelRef.current
    const width = panel?.offsetWidth || 400
    const height = panel?.offsetHeight || 600
    return {
      x: Math.round(Math.min(Math.max(8, x), window.innerWidth - width - 8)),
      y: Math.round(Math.min(Math.max(8, y), window.innerHeight - height - 8)),
    }
  }

  // Drag the window by its header (desktop only).
  function startDrag(event) {
    if (event.button !== 0 || window.innerWidth <= 760 || event.target.closest('button')) return
    const rect = panelRef.current.getBoundingClientRect()
    const offsetX = event.clientX - rect.left
    const offsetY = event.clientY - rect.top
    setDragging(true)
    const move = moveEvent => setPosition(clamp(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY))
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    event.preventDefault()
  }

  function resetPosition() {
    setPosition(null)
    try {
      localStorage.removeItem(POSITION_KEY)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!position || dragging) return
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify(position))
    } catch {
      // ignore
    }
  }, [position, dragging])

  // A saved spot may be off screen on a smaller window: pull it back in.
  useLayoutEffect(() => {
    setPosition(current => (current ? clamp(current.x, current.y) : current))
    const onResize = () => setPosition(current => (current ? clamp(current.x, current.y) : current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    stickToBottomRef.current = true
    const onKey = event => {
      if (event.key === 'Escape' && !document.querySelector('.modal-backdrop')) onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function send() {
    const text = draft.trim()
    if (!text || sending) return
    if (chatTab === 'ai') {
      await sendAi(text)
      return
    }
    setSending(true)
    setSendError('')
    try {
      await chat.send(text)
      setDraft('')
      stickToBottomRef.current = true
    } catch (error) {
      setSendError(error.message || 'Couldn’t send. Try again.')
    } finally {
      setSending(false)
    }
  }

  async function sendAi(message) {
    const text = message.trim()
    if (!text || aiSending) return
    const history = aiMessages.map(item => ({ role: item.role, content: item.content }))
    setAiMessages(current => [...current, { role: 'user', content: text }])
    setDraft('')
    setAiSending(true)
    setSendError('')
    const payload = { user_id: user?.id, message: text, history }
    console.log('[StudyBuddy] sending:', JSON.stringify(payload).slice(0, 200))
    try {
      const response = await fetch(`${api}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await response.json().catch(() => ({}))
      console.log('[StudyBuddy] response:', response.status, JSON.stringify(data).slice(0, 300))
      if (!response.ok) throw new Error(data.detail || `Request failed (${response.status})`)
      setAiMessages(current => [...current, { role: 'assistant', content: data.reply }])
      stickToBottomRef.current = true
    } catch (error) {
      console.error('[StudyBuddy] error:', error)
      setSendError(error.message || 'Could not reach StudyBuddy. Try again.')
    } finally {
      setAiSending(false)
    }
  }

  async function remove(messageId) {
    const ok = await confirm({
      title: 'Delete this message?',
      message: 'It will show as “Message deleted” for everyone.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    chat.remove(messageId).catch(error => setSendError(error.message))
  }

  let lastDay = ''
  return (
        <section
          ref={panelRef}
          className={dragging ? 'chat-panel chat-floating dragging' : 'chat-panel chat-floating'}
          style={position ? { left: position.x, top: position.y, right: 'auto', bottom: 'auto' } : undefined}
          aria-label="Group chat"
        >
          <header
            className="chat-header chat-drag-handle"
            onPointerDown={startDrag}
            onDoubleClick={event => {
              if (!event.target.closest('button')) resetPosition()
            }}
            title="Drag to move · double-click to put it back"
          >
            <GripHorizontal size={16} className="chat-grip" aria-hidden="true" />
            <div>
              <strong>{chatTab === 'ai' ? 'StudyBuddy' : 'Group chat'}</strong>
              <span>{chatTab === 'ai' ? 'Your personal study assistant' : `${users.length} member${users.length === 1 ? '' : 's'} · reports and messages`}</span>
            </div>
            {chatTab === 'group' && <button type="button" className="chat-report-button" onClick={onOpenReport}>
              <ClipboardList size={14} /> Daily report
            </button>}
            {onClose && (
              <button type="button" className="chat-close" onClick={onClose} aria-label="Close chat"><X size={18} /></button>
            )}
          </header>

          <div className="chat-tab-bar" role="tablist" aria-label="Chat mode">
            <button type="button" role="tab" aria-selected={chatTab === 'group'} className={chatTab === 'group' ? 'chat-tab active' : 'chat-tab'} onClick={() => { setChatTab('group'); setSendError('') }}>Group</button>
            <button type="button" role="tab" aria-selected={chatTab === 'ai'} className={chatTab === 'ai' ? 'chat-tab active' : 'chat-tab'} onClick={() => { setChatTab('ai'); setSendError('') }}>StudyBuddy</button>
          </div>

          {chatTab === 'group' && reportReminder && (
            <div className="chat-reminder">
              <span>You haven’t posted today’s daily report yet.</span>
              <button type="button" onClick={onOpenReport}>Write it now</button>
            </div>
          )}
          {chatTab === 'group' ? <div className="chat-list" ref={listRef} onScroll={onScroll}>
            {!chat.loaded && <p className="chat-empty">Loading messages…</p>}
            {chat.loaded && !visible.length && (
              <p className="chat-empty">No messages yet. Say hi, or post your first daily report.</p>
            )}
            {visible.map(message => {
              const time = toDate(message.created_at)
              const key = time ? dayKeyOf(time) : ''
              const separator = key !== lastDay ? <div className="chat-day" key={`day-${key}`}><span>{time ? dayLabel(time) : ''}</span></div> : null
              lastDay = key
              return [
                separator,
                <MessageItem
                  key={message.id}
                  message={message}
                  author={byId[message.user_id]}
                  mine={message.user_id === user?.id}
                  people={people}
                  onReact={(id, emoji) => chat.react(id, emoji).catch(error => setSendError(error.message))}
                  onDelete={remove}
                />,
              ]
            })}
          </div> : <div className="chat-list ai-chat-list" ref={listRef} onScroll={onScroll}>
            {!aiMessages.length && !aiSending && (
              <div className="ai-suggestions">
                <p>Ask StudyBuddy about your progress</p>
                {[
                  'How much did I study this week?',
                  'Compare me with my top friend',
                  'Where should I focus?',
                  "What's my streak?",
                ].map(suggestion => <button key={suggestion} type="button" className="ai-suggestion" onClick={() => sendAi(suggestion)}>{suggestion}</button>)}
              </div>
            )}
            {aiMessages.map((item, index) => (
              <div className={item.role === 'user' ? 'chat-row mine ai-message' : 'chat-row ai-message'} key={`${item.role}-${index}`}>
                <div className="chat-content">
                  {item.role === 'assistant' && <span className="ai-message-label"><Bot size={12} /> StudyBuddy</span>}
                  <div className="chat-bubble">{item.content}</div>
                </div>
              </div>
            ))}
            {aiSending && <div className="chat-row ai-message"><div className="chat-content"><span className="ai-message-label"><Bot size={12} /> StudyBuddy</span><div className="ai-typing" aria-label="StudyBuddy is thinking"><i /><i /><i /></div></div></div>}
          </div>}

          {(sendError || (chatTab === 'group' && chat.error)) && <p className="chat-error">{sendError || chat.error}</p>}
          <form className="chat-composer" onSubmit={event => { event.preventDefault(); send() }}>
            <textarea
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  send()
                }
              }}
              placeholder={chatTab === 'ai' ? 'Ask StudyBuddy…' : 'Message the group…  (Shift+Enter for a new line)'}
              rows={1}
              maxLength={2000}
            />
            <button type="submit" disabled={!draft.trim() || sending || aiSending} aria-label="Send"><Send size={16} /></button>
          </form>
        </section>
  )
}
