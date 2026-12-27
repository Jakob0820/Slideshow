import { useEffect, useState, type JSX } from 'react'
import type { MediaItem } from '../../../shared/types'
import { fileUrl, thumbUrl } from '../player/mediaUrl'
import { probeVideo } from '../player/probe'
import Icon from './Icon'
import Preview from './Preview'

type Problem = 'missing' | 'broken' | null

const formatDuration = (seconds: number): string =>
  Number.isFinite(seconds)
    ? `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`
    : ''

/** Ein Foto oder Video im Editor */
export default function Mount({
  item,
  position,
  onEdit,
  onRemove
}: {
  item: MediaItem
  position: number
  onEdit(): void
  onRemove(): void
}): JSX.Element {
  const [source, setSource] = useState<'thumb' | 'file' | 'none'>('thumb')
  const [problem, setProblem] = useState<Problem>(item.missing ? 'missing' : null)
  const [duration, setDuration] = useState<number | null>(null)

  useEffect(() => {
    if (item.kind !== 'video' || item.missing) return
    let active = true
    probeVideo(item.id).then((seconds) => {
      if (!active) return
      if (seconds === null) setProblem('broken')
      else setDuration(seconds)
    })
    return () => {
      active = false
    }
  }, [item.id, item.kind, item.missing])

  const { trim } = item
  const length = trim ? trim.end - trim.start : duration

  function onImageError(): void {
    // Ohne Vorschau vom Betriebssystem zeigen wir das Foto selbst.
    if (source === 'thumb' && item.kind === 'image') return setSource('file')
    setSource('none')
    if (item.kind === 'image') setProblem('broken')
  }

  return (
    <>
      <div className="window">
        {item.photo && !item.missing && !problem && (
          <Preview item={item} width={480} onError={() => setProblem('broken')} />
        )}
        {!item.photo && !item.missing && source !== 'none' && (
          <img
            src={source === 'thumb' ? thumbUrl(item.id) : fileUrl(item.id)}
            alt=""
            loading="lazy"
            draggable={false}
            onError={onImageError}
          />
        )}
        {problem && (
          <p className="problem">
            {problem === 'missing' ? 'Datei nicht gefunden' : 'Lässt sich hier nicht abspielen'}
          </p>
        )}
        {item.kind === 'video' && !problem && (
          <span className="duration">
            <Icon name="play" />
            {length !== null && formatDuration(length)}
          </span>
        )}
      </div>
      <div className="mount-label">
        <span className="position">{position}</span>
        <span className="file-name" title={item.name}>
          {item.name}
        </span>
        {!problem && (
          <button
            className="remove edit"
            aria-label={`${item.name} bearbeiten`}
            title={item.kind === 'image' ? 'Foto bearbeiten' : 'Video kürzen'}
            onClick={(event) => {
              // Sonst würde der Klick das Bild zugleich als Startbild auswählen.
              event.stopPropagation()
              onEdit()
            }}
          >
            <Icon name="edit" />
          </button>
        )}
        <button
          className="remove"
          aria-label={`${item.name} entfernen`}
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
        >
          <Icon name="close" />
        </button>
      </div>
    </>
  )
}
