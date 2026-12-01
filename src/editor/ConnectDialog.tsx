import { useEffect, useId, useRef, useState } from 'react'
import type { UnitConfig, UnitTypeInfo } from '../api'

interface Props {
  from: string
  to: string
  unit: UnitConfig
  type?: UnitTypeInfo
  onConfirm: (label: string | null) => void
  onCancel: () => void
}

const NEXT = '\u0000next'
const CUSTOM = '\u0000custom'

/** Asked after dragging a connection: which route (or `next`) it is. */
export function ConnectDialog({ from, to, unit, type, onConfirm, onCancel }: Props) {
  const routes = unit.routes ?? {}
  const suggested = type?.routes ?? []
  const firstFree = suggested.find((r) => !(r in routes))
  const [choice, setChoice] = useState(firstFree ?? (unit.next ? CUSTOM : NEXT))
  const [custom, setCustom] = useState('')
  const titleId = useId()
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => {
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  const label = choice === NEXT ? null : choice === CUSTOM ? custom.trim() : choice
  const valid = label === null || label.length > 0
  const replaces = label === null ? unit.next : label ? routes[label] : undefined

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) onConfirm(label)
        }}
      >
        <h3 id={titleId}>
          Connect <code>{from}</code> → <code>{to}</code>
        </h3>
        <p className="muted small">When should the workflow go from {from} to {to}?</p>
        <fieldset className="choices">
          <legend className="sr-only">Connection</legend>
          {suggested.map((r, i) => (
            <label key={r} className="choice">
              <input
                ref={i === 0 ? first : undefined}
                type="radio"
                name="label"
                checked={choice === r}
                onChange={() => setChoice(r)}
              />
              <span>
                On route <code>{r}</code>
                {r in routes && <span className="muted small"> (now goes to {routes[r]})</span>}
              </span>
            </label>
          ))}
          <label className="choice">
            <input
              ref={suggested.length === 0 ? first : undefined}
              type="radio"
              name="label"
              checked={choice === NEXT}
              onChange={() => setChoice(NEXT)}
            />
            <span>
              By default (<code>next</code>)
              {unit.next && <span className="muted small"> (now goes to {unit.next})</span>}
            </span>
          </label>
          <label className="choice">
            <input type="radio" name="label" checked={choice === CUSTOM} onChange={() => setChoice(CUSTOM)} />
            <span>On another route:</span>
            <input
              type="text"
              className="input input--inline"
              aria-label="Route label"
              placeholder="label"
              value={custom}
              onFocus={() => setChoice(CUSTOM)}
              onChange={(e) => setCustom(e.target.value)}
            />
          </label>
        </fieldset>
        {replaces && replaces !== to && (
          <p className="warn small">This replaces the move to {replaces}.</p>
        )}
        <div className="modal__actions">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="button button--primary" disabled={!valid}>
            Connect
          </button>
        </div>
      </form>
    </div>
  )
}
