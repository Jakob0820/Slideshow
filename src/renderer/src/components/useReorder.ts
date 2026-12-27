import { useState, type DragEvent, type HTMLAttributes, type KeyboardEvent } from 'react'

type EntryProps = Pick<
  HTMLAttributes<HTMLElement>,
  'draggable' | 'onDragStart' | 'onDragOver' | 'onDrop' | 'onDragEnd' | 'onKeyDown' | 'className'
>

/** Umsortieren per Ziehen, oder mit Alt + Pfeiltasten auf dem ausgewählten Eintrag. */
export function useReorder(
  length: number,
  direction: 'grid' | 'column',
  onMove: (from: number, to: number) => void
): (index: number) => EntryProps {
  const [dragged, setDragged] = useState<number | null>(null)
  /** Lücke vor dem Eintrag mit diesem Index */
  const [gap, setGap] = useState<number | null>(null)

  const reset = (): void => {
    setDragged(null)
    setGap(null)
  }

  return (index) => ({
    draggable: true,
    className: [
      dragged === index && 'is-dragged',
      gap === index && 'gap-before',
      gap === length && index === length - 1 && 'gap-after'
    ]
      .filter(Boolean)
      .join(' '),
    onDragStart(event: DragEvent) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', '')
      setDragged(index)
    },
    onDragOver(event: DragEvent) {
      if (dragged === null) return
      event.preventDefault()
      const box = event.currentTarget.getBoundingClientRect()
      const second =
        direction === 'grid'
          ? event.clientX > box.left + box.width / 2
          : event.clientY > box.top + box.height / 2
      setGap(index + (second ? 1 : 0))
    },
    onDrop(event: DragEvent) {
      if (dragged === null) return
      event.preventDefault()
      if (gap !== null) {
        const to = gap > dragged ? gap - 1 : gap
        if (to !== dragged) onMove(dragged, to)
      }
      reset()
    },
    onDragEnd: reset,
    onKeyDown(event: KeyboardEvent) {
      if (!event.altKey) return
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
      if (!step) return
      event.preventDefault()
      const to = index + step
      if (to >= 0 && to < length) onMove(index, to)
    }
  })
}
