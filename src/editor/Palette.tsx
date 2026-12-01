import { categoryOf, type UnitCategory, type UnitTypeInfo } from '../api'

export const UNIT_TYPE_MIME = 'application/x-workflow-unit-type'

const GROUPS: { category: UnitCategory; title: string; hint: string }[] = [
  { category: 'start', title: 'Start', hint: 'How a run begins. One per workflow.' },
  { category: 'process', title: 'Process', hint: 'Do work and pick the next unit.' },
  { category: 'end', title: 'End', hint: 'Finish the run.' },
]

interface Props {
  types: UnitTypeInfo[]
  /** The workflow already has its start unit, so no other can be added. */
  hasStart?: boolean
  onAdd: (type: UnitTypeInfo) => void
}

/** Unit types to drag onto the canvas (or click to add in the middle), grouped by category. */
export function Palette({ types, hasStart, onAdd }: Props) {
  return (
    <div className="palette" aria-label="Unit types">
      <h3>Units</h3>
      <p className="muted small">Drag onto the canvas, or click to add.</p>
      {GROUPS.map(({ category, title, hint }) => {
        const shown = types.filter((t) => categoryOf(t) === category)
        if (shown.length === 0) return null
        const blocked = category === 'start' && hasStart
        return (
          <section key={category} className={`palette__group palette__group--${category}`} aria-label={`${title} units`}>
            <h4 className="palette__group-title">{title}</h4>
            <p className="muted small">{blocked ? 'This workflow has its start unit.' : hint}</p>
            <ul>
              {shown.map((t) => (
                <li key={t.name}>
                  <button
                    type="button"
                    className="palette__item"
                    draggable={!blocked}
                    disabled={blocked}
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
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
