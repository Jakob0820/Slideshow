import { useEffect, useEffectEvent, useRef, type JSX } from 'react'
import type { MediaItem } from '../../../shared/types'
import { drawPreview } from '../player/picture'

/** Kleines Bild eines bearbeiteten Fotos */
export default function Preview({
  item,
  width,
  onError
}: {
  item: Pick<MediaItem, 'id' | 'photo'>
  width: number
  onError(): void
}): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const fail = useEffectEvent(onError)
  useEffect(() => {
    let active = true
    void drawPreview(canvas.current!, item, width).then((ok) => {
      if (active && !ok) fail()
    })
    return () => {
      active = false
    }
  }, [item, width])
  return <canvas ref={canvas} />
}
