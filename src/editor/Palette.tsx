import type { UnitTypeInfo } from '../api'

export const UNIT_TYPE_MIME = 'application/x-workflow-unit-type'

interface Props {
  types: UnitTypeInfo[]
  onAdd: (type: UnitTypeInfo) => void
}

/** Unit types to drag onto the canvas (or click to add in the middle). */
export function Palette({ types, onAdd }: Props) {
  return (
    <div className="palette" aria-label="Unit types">
      <h3>Units</h3>
      <p className="muted small">Drag onto the canvas, or click to add.</p>
      <ul>
        {types.map((t) => (
          <li key={t.name}>
            <button
              type="button"
              className="palette__item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(UNIT_TYPE_MIME, t.name)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => onAdd(t)}
              title={t.description}
              aria-label={`Add ${t.name}`}
            >
              <span className="palette__name">{t.name}</span>
              {t.description && <span className="palette__desc">{t.description}</span>}
              <span className="palette__meta">
                {t.routes.length > 0 && t.routes.map((r) => <code key={r}>{r}</code>)}
                {t.ends && <span className="badge badge--end">ends</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
