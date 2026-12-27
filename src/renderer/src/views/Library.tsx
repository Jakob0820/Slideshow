import { useCallback, useEffect, useState, type JSX } from 'react'
import type { ShowSummary, Slideshow } from '../../../shared/types'
import Icon from '../components/Icon'
import Preview from '../components/Preview'
import { fileUrl, thumbUrl } from '../player/mediaUrl'

interface Props {
  attempt(action: () => Promise<void>): void
  onOpen(show: Slideshow, isNew: boolean): void
  onPlay(show: Slideshow): void
  onDelete(showId: string): void
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function describe(show: ShowSummary): string {
  const parts = [
    show.photoCount && count(show.photoCount, 'Foto', 'Fotos'),
    show.videoCount && count(show.videoCount, 'Video', 'Videos'),
    show.musicCount && count(show.musicCount, 'Musikstück', 'Musikstücke')
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'Noch leer'
}

export default function Library({ attempt, onOpen, onPlay, onDelete }: Props): JSX.Element {
  const [shows, setShows] = useState<ShowSummary[] | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  const refresh = useCallback(async () => setShows(await window.api.listShows()), [])
  useEffect(() => attempt(refresh), [attempt, refresh])

  const create = (): void => attempt(async () => onOpen(await window.api.createShow(), true))

  const open = (id: string): void =>
    attempt(async () => onOpen(await window.api.getShow(id), false))

  const play = (id: string): void => attempt(async () => onPlay(await window.api.getShow(id)))

  const rename = (show: ShowSummary, name: string): void => {
    setRenaming(null)
    if (name.trim() === show.name) return
    attempt(async () => {
      await window.api.renameShow(show.id, name)
      await refresh()
    })
  }

  if (!shows) return <main className="library" />

  if (shows.length === 0) {
    return (
      <main className="library is-empty">
        <h1>Leg deine erste Diashow an</h1>
        <p>Wähle Fotos und Videos aus, füge Musik hinzu und spiel alles im Vollbild ab.</p>
        <button className="button primary" onClick={create}>
          Neue Diashow
        </button>
      </main>
    )
  }

  return (
    <main className="library">
      <header>
        <h1>Diashows</h1>
        <button className="button" onClick={create}>
          Neue Diashow
        </button>
      </header>
      <ul className="shows">
        {shows.map((show) => (
          <li key={show.id}>
            <div className="show-main">
              {/* Für Tastatur und Vorlesehilfen reicht der Name, er öffnet dasselbe. */}
              <button
                className="covers"
                aria-hidden="true"
                tabIndex={-1}
                onClick={() => open(show.id)}
              >
                <span className="cover-row">
                  {show.covers.map((cover) => (
                    <Cover key={cover.id} cover={cover} />
                  ))}
                  {show.covers.length === 0 && <span className="mount" />}
                </span>
              </button>
              <div className="show-text">
                {renaming === show.id ? (
                  <input
                    autoFocus
                    aria-label="Name der Diashow"
                    defaultValue={show.name}
                    onFocus={(event) => event.target.select()}
                    onBlur={(event) => rename(show, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                      if (event.key === 'Escape') {
                        event.currentTarget.value = show.name
                        event.currentTarget.blur()
                      }
                    }}
                  />
                ) : (
                  <button className="show-open" onClick={() => open(show.id)}>
                    {show.name}
                  </button>
                )}
                <p>{describe(show)}</p>
              </div>
            </div>
            <div className="show-actions">
              <button className="text-button" onClick={() => setRenaming(show.id)}>
                Umbenennen
              </button>
              <button
                className="text-button"
                onClick={() =>
                  attempt(async () => {
                    if (!(await window.api.deleteShow(show.id))) return
                    onDelete(show.id)
                    await refresh()
                  })
                }
              >
                Löschen
              </button>
              <button
                className="lamp"
                aria-label={`${show.name} abspielen`}
                disabled={show.photoCount + show.videoCount === 0}
                onClick={() => play(show.id)}
              >
                <Icon name="play" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}

function Cover({ cover }: { cover: ShowSummary['covers'][number] }): JSX.Element {
  const { id, photo } = cover
  const [source, setSource] = useState<string | null>(thumbUrl(id))
  return (
    <span className="mount">
      {photo && source && <Preview item={cover} width={160} onError={() => setSource(null)} />}
      {!photo && source && (
        <img
          src={source}
          alt=""
          draggable={false}
          onError={() => setSource(source === thumbUrl(id) ? fileUrl(id) : null)}
        />
      )}
    </span>
  )
}
