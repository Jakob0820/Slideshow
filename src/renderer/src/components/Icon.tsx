import type { JSX } from 'react'

const PATHS = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  previous: 'M6 5h2.5v14H6zM19 5v14L9.5 12z',
  next: 'M15.5 5H18v14h-2.5zM5 5v14l9.5-7z',
  volume:
    'M4 9.2v5.6h3.6L12.5 19V5L7.6 9.2zM15 8.6v6.8a4 4 0 0 0 0-6.8zM15 4.6v2.1a5.8 5.8 0 0 1 0 10.6v2.1a7.8 7.8 0 0 0 0-14.8z',
  fullscreen: 'M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z',
  edit: 'M4 16.6 15.2 5.4l3.4 3.4L7.4 20H4zM16.5 4.1l1.2-1.2a1 1 0 0 1 1.4 0l2 2a1 1 0 0 1 0 1.4l-1.2 1.2z',
  close:
    'M6.4 4.6 12 10.2l5.6-5.6 1.8 1.8L13.8 12l5.6 5.6-1.8 1.8L12 13.8l-5.6 5.6-1.8-1.8L10.2 12 4.6 6.4z',
  back: 'M14.5 4.5 7 12l7.5 7.5 1.8-1.8L10.6 12l5.7-5.7z'
} as const

/** Aus Linien statt aus Flächen */
const LINES = {
  upload: 'M12 16V4.5M6.5 9.5 12 4l5.5 5.5M4 15v5h16v-5',
  undo: 'M9 5 4 10l5 5M4 10c7.5-1 14 1.5 16.5 8.5',
  turn: 'M3 11.5h9.5V21H3zM9 4.5A10 10 0 0 1 19 14.5M15 11l4 4 4-4',
  crop: 'M6 1.5V18h16.5M1.5 6H18v16.5'
} as const

export default function Icon({
  name
}: {
  name: keyof typeof PATHS | keyof typeof LINES
}): JSX.Element {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {name in LINES ? (
        <path className="line" d={LINES[name as keyof typeof LINES]} />
      ) : (
        <path d={PATHS[name as keyof typeof PATHS]} />
      )}
    </svg>
  )
}
