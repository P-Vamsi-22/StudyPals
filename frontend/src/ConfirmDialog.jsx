import { useEffect, useRef, useState } from 'react'

// In-app replacement for the browser's confirm() pop-up.
// Usage:
//   const [confirm, confirmDialog] = useConfirm()
//   if (await confirm({ title: 'Delete Maths?', message: '…', confirmLabel: 'Delete', danger: true })) { … }
//   …and render {confirmDialog} somewhere in the component.
export function useConfirm() {
  const [request, setRequest] = useState(null)

  function confirm(options) {
    return new Promise(resolve => setRequest({ ...options, resolve }))
  }

  function close(answer) {
    request?.resolve(answer)
    setRequest(null)
  }

  const dialog = request ? <ConfirmDialog {...request} onAnswer={close} /> : null
  return [confirm, dialog]
}

function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, onAnswer }) {
  const cancelRef = useRef(null)

  useEffect(() => {
    // Start on Cancel so a stray Enter doesn't delete anything.
    cancelRef.current?.focus()
    const onKey = event => {
      if (event.key === 'Escape') onAnswer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onAnswer])

  return (
    <div className="modal-backdrop" onMouseDown={() => onAnswer(false)}>
      <div
        className="modal small-modal confirm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onMouseDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-heading">
          <div>
            <p>{danger ? 'PLEASE CONFIRM' : 'CONFIRM'}</p>
            <h2 id="confirm-title">{title}</h2>
          </div>
        </div>
        {message && <p className="confirm-message">{message}</p>}
        <div className="modal-actions-row confirm-actions">
          <button type="button" className="secondary-button" ref={cancelRef} onClick={() => onAnswer(false)}>
            {cancelLabel}
          </button>
          <button type="button" className={danger ? 'primary-button confirm-danger' : 'primary-button'} onClick={() => onAnswer(true)}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
