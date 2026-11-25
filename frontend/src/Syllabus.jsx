import { useEffect, useMemo, useState } from 'react'
import { SYLLABUS } from './syllabusData.js'
import { useConfirm } from './ConfirmDialog.jsx'

const API = import.meta.env.VITE_API_URL || 'https://studypals-tx4y.onrender.com'

const parsedSyllabus = SYLLABUS.map(([name, meta, compact]) => ({
  name,
  meta,
  groups: compact.split('|').filter(Boolean).map(groupString => {
    const splitAt = groupString.indexOf('=')
    const groupName = splitAt >= 0 ? groupString.slice(0, splitAt) : 'Other'
    const topics = (splitAt >= 0 ? groupString.slice(splitAt + 1) : '').split('~').filter(Boolean).map(topicString => ({
      priority: topicString[0],
      text: topicString.slice(2),
    }))
    return { name: groupName, topics }
  }),
}))

export default function Syllabus({ userId }) {
  const [ticks, setTicks] = useState(() => new Set())
  const [confirm, confirmDialog] = useConfirm()
  const [filter, setFilter] = useState('All')
  const [openSubjects, setOpenSubjects] = useState(() => new Set())

  useEffect(() => {
    if (!userId) return
    fetch(`${API}/api/syllabus/${userId}`)
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (data?.checked_ids) setTicks(new Set(data.checked_ids))
      })
      .catch(() => {})
  }, [userId])

  function saveTicks(nextTicks) {
    if (!userId) return
    fetch(`${API}/api/syllabus/${userId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checked_ids: [...nextTicks] }),
    }).catch(() => {})
  }

  const allTopics = useMemo(
    () => parsedSyllabus.flatMap((subject, subjectIndex) =>
      subject.groups.flatMap((group, groupIndex) =>
        group.topics.map((topic, topicIndex) => ({
          id: `${subjectIndex}-${groupIndex}-${topicIndex}`,
          subjectIndex,
          groupIndex,
          topicIndex,
          subject,
          group,
          topic,
        })),
      ),
    ),
    [],
  )

  const doneCount = allTopics.filter(item => ticks.has(item.id)).length
  const totalCount = allTopics.length
  const donePercent = totalCount ? Math.round(doneCount / totalCount * 100) : 0
  const highTopics = allTopics.filter(item => item.topic.priority === 'H')
  const highDone = highTopics.filter(item => ticks.has(item.id)).length
  const highPercent = highTopics.length ? Math.round(highDone / highTopics.length * 100) : 0

  function matchesFilter(topic) {
    if (filter === 'All') return true
    if (filter === 'Pending') return !ticks.has(topic.id)
    return topic.priority === filter[0]
  }

  function updateTick(id) {
    const next = new Set(ticks)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setTicks(next)
    saveTicks(next)
  }

  function handleClick(event) {
    const filterButton = event.target.closest('[data-filter]')
    if (filterButton) {
      setFilter(filterButton.dataset.filter)
      return
    }

    if (event.target.closest('[data-reset]')) {
      confirm({
        title: 'Clear all ticks?',
        message: 'Every ticked syllabus topic will be unticked. This can’t be undone.',
        confirmLabel: 'Clear ticks',
        danger: true,
      }).then(ok => {
        if (!ok) return
        const next = new Set()
        setTicks(next)
        saveTicks(next)
      })
      return
    }

    const checkbox = event.target.closest('[data-topic]')
    if (checkbox) {
      event.preventDefault()
      updateTick(checkbox.dataset.topic)
    }
  }

  function renderSubject(subject, subjectIndex) {
    const subjectTopics = allTopics.filter(item => item.subjectIndex === subjectIndex)
    const subjectDone = subjectTopics.filter(item => ticks.has(item.id)).length
    const subjectPercent = subjectTopics.length ? Math.round(subjectDone / subjectTopics.length * 100) : 0

    const visibleGroups = subject.groups.map((group, groupIndex) => ({
      group,
      groupIndex,
      topics: group.topics
        .map((topic, topicIndex) => ({ topic, topicIndex, id: `${subjectIndex}-${groupIndex}-${topicIndex}` }))
        .filter(item => matchesFilter({ ...item.topic, id: item.id })),
    })).filter(item => item.topics.length)

    if (!visibleGroups.length) return null

    return (
      <details
        className="syllabus-card"
        key={subjectIndex}
        open={openSubjects.has(subjectIndex)}
        onToggle={event => {
          const next = new Set(openSubjects)
          if (event.currentTarget.open) next.add(subjectIndex)
          else next.delete(subjectIndex)
          setOpenSubjects(next)
        }}
      >
        <summary>
          <div className="subject-summary">
            <div>
              <strong>{subject.name}</strong>
              <span>{subject.meta}</span>
            </div>
            <div className="subject-progress">
              <strong>{subjectDone}/{subjectTopics.length}</strong>
              <div><span style={{ width: `${subjectPercent}%` }} /></div>
            </div>
          </div>
        </summary>
        <div className="subject-body">
          {visibleGroups.map(({ group, groupIndex, topics }) => (
            <section className="syllabus-group" key={groupIndex}>
              <h3>{group.name}</h3>
              {topics.map(({ topic, topicIndex, id }) => {
                const done = ticks.has(id)
                const priorityName = topic.priority === 'H' ? 'High' : topic.priority === 'M' ? 'Medium' : 'Low'
                return (
                  <label className={done ? 'syllabus-topic done' : 'syllabus-topic'} key={topicIndex}>
                    <input
                      type="checkbox"
                      checked={done}
                      data-topic={id}
                      readOnly
                    />
                    <span>{topic.text}</span>
                    <em className={`priority priority-${topic.priority.toLowerCase()}`}>{priorityName}</em>
                  </label>
                )
              })}
            </section>
          ))}
        </div>
      </details>
    )
  }

  function render() {
    return (
      <div className="syllabus-page" onClick={handleClick}>
        <header className="syllabus-header">
          <div>
            <p className="eyebrow">GATE CSE 2027</p>
            <h2>Syllabus tracker</h2>
          </div>
          <button className="reset-button" data-reset="true">Reset ticks</button>
        </header>

        <section className="overall-progress">
          <div className="progress-copy">
            <strong>{doneCount} of {totalCount} done</strong>
            <span>{donePercent}%</span>
          </div>
          <div className="progress-track"><span style={{ width: `${donePercent}%` }} /></div>
        </section>

        <section className="high-progress">
          <div className="progress-copy">
            <strong>High priority</strong>
            <span>{highDone} / {highTopics.length}</span>
          </div>
          <div className="progress-track"><span style={{ width: `${highPercent}%` }} /></div>
        </section>

        <nav className="syllabus-filters" aria-label="Syllabus filters">
          {['All', 'High', 'Medium', 'Low', 'Pending'].map(name => (
            <button className={filter === name ? 'active' : ''} data-filter={name} key={name}>{name}</button>
          ))}
        </nav>

        <div className="syllabus-list">
          {parsedSyllabus.map((subject, subjectIndex) => renderSubject(subject, subjectIndex))}
        </div>

        <footer className="syllabus-footer">
          Priorities are approximate groupings from past-year trends and are not official.
          {' '}<a href="https://gate2027.iitm.ac.in/static/doc/GATE2027_Syllabus/CS_GATE2027_Syllabus.pdf" target="_blank" rel="noreferrer">Official GATE 2027 syllabus PDF</a>
        </footer>
      </div>
    )
  }

  return (
    <>
      {render()}
      {confirmDialog}
    </>
  )
}
