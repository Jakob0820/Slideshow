import { useId, type JSX } from 'react'

/** Kleines i, das seine Erklärung zeigt, sobald die Maus darauf liegt oder es den Fokus hat */
export default function Info({ children }: { children: string }): JSX.Element {
  const id = useId()
  const anchor = `--info-${id.replace(/[^\w-]/g, '')}`
  return (
    <>
      <button
        type="button"
        className="info"
        aria-label="Erklärung"
        aria-describedby={id}
        style={{ anchorName: anchor }}
      >
        i
      </button>
      <span className="info-text" role="tooltip" id={id} style={{ positionAnchor: anchor }}>
        {children}
      </span>
    </>
  )
}
