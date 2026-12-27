import { useEffect, useState, type DragEvent, type JSX } from 'react'
import {
  LIMITS,
  moveInList,
  type AddResult,
  type ListName,
  type MediaItem,
  type MusicTrack,
  type PlaybackSettings,
  type Slideshow
} from '../../../shared/types'
import Icon from '../components/Icon'
import Info from '../components/Info'
import Mount from '../components/Mount'
import Slider from '../components/Slider'
import { useReorder } from '../components/useReorder'
import { analyzeTrack } from '../player/analyzer'
import PhotoEditor from './PhotoEditor'
import VideoEditor from './VideoEditor'
import { YouTubeLinkInput } from '../components/YoutubeLinkInput'

interface Props {
  initial: Slideshow
  isNew: boolean
  attempt(action: () => Promise<void>): void
  notify(message: string): void
  onBack(): void
  onPlay(show: Slideshow, startId: string | null): void
  /** Meldet jeden neuen Stand, damit eine laufende Diashow ihn übernimmt. */
  onChange(show: Slideshow): void
  onVolume(listener: (showId: string, volume: number) => void): () => void
}

const seconds = (value: number): string =>
  `${value.toLocaleString('de')} ${value === 1 ? 'Sekunde' : 'Sekunden'}`

const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

export default function Editor(props: Props): JSX.Element {
  const { initial, isNew, attempt, notify, onBack, onPlay, onChange, onVolume } = props
  const [show, setShow] = useState(initial)
  const [name, setName] = useState(initial.name)
  const [fileOver, setFileOver] = useState(false)
  /** Das Bild, mit dem das nächste Diashow-Fenster beginnt */
  const [startId, setStartId] = useState<string | null>(null)

  /** ID des Fotos oder Videos, das gerade bearbeitet wird */
  const [editedId, setEditedId] = useState<string | null>(null)
  const edited = show.items.find((item) => item.id === editedId)

  const [ytBusy, setYtBusy] = useState(false)
  const [ytProgress, setYtProgress] = useState<number | null>(null)

  const { id: showId, music } = show
  useEffect(() => {
    const update = (trackId: string, rhythm: MusicTrack['rhythm']): void =>
      setShow((current) => ({
        ...current,
        music: current.music.map((track) => (track.id === trackId ? { ...track, rhythm } : track))
      }))
    for (const track of music) {
      if (track.missing || track.rhythm !== undefined) continue
      analyzeTrack(showId, track).then(
        (rhythm) => update(track.id, rhythm),
        // Unlesbare Lieder überspringt der Player ohnehin.
        () => update(track.id, null)
      )
    }
  }, [showId, music])

  useEffect(() => onChange(show), [onChange, show])

  useEffect(
    () =>
      onVolume((id, musicVolume) => {
        if (id !== showId) return
        setShow((current) => ({ ...current, settings: { ...current.settings, musicVolume } }))
      }),
    [onVolume, showId]
  )

  function applyAdded(result: AddResult): void {
    const known = new Set(show.items.map((item) => item.id))
    const fresh = result.show.items.filter((item) => !known.has(item.id))
    setShow((current) => ({ ...current, items: result.show.items, music: result.show.music }))
    // Ein einzelnes Foto oder Video lässt sich sofort anpassen.
    if (result.added === 1 && fresh.length === 1) setEditedId(fresh[0].id)
    if (result.rejected.length) {
      const names = result.rejected.slice(0, 3).join(', ')
      const more = result.rejected.length - 3
      notify(`Format nicht unterstützt: ${names}${more > 0 ? ` und ${more} weitere` : ''}`)
    } else if (!result.added) {
      notify('Darin sind keine passenden Fotos, Videos oder Musikstücke.')
    }
  }

  const pick = (list: ListName): void =>
    attempt(async () => {
      const result = await window.api.pickFiles(show.id, list)
      if (result) applyAdded(result)
    })

  function move(list: ListName, from: number, to: number): void {
    const { id } = show[list][from]
    setShow((current) => ({ ...current, [list]: moveInList<unknown>(current[list], from, to) }))
    attempt(() => window.api.moveEntry(show.id, list, id, to))
  }

  const pickFromYT = (list: ListName, url: string): void =>
  attempt(async () => {
    setYtBusy(true)
    const stopListening = window.api.onYouTubeProgress(setYtProgress)
    try {
      const result = await window.api.addFromYouTube(show.id, list, url)
      if (result) applyAdded(result)
    } finally {
      stopListening()
      setYtBusy(false)
      setYtProgress(null)
    }
  })

  function finishEditing(item: MediaItem): void {
    setShow((current) => ({
      ...current,
      items: current.items.map((entry) => (entry.id === item.id ? item : entry))
    }))
    setEditedId(null)
  }

  function closeUnreadable(item: MediaItem): void {
    setEditedId(null)
    notify(`${item.name} lässt sich auf diesem Rechner nicht anzeigen.`)
  }

  function remove(list: ListName, id: string): void {
    if (id === startId) setStartId(null)
    setShow((current) => ({
      ...current,
      [list]: (current[list] as { id: string }[]).filter((entry) => entry.id !== id)
    }))
    attempt(() => window.api.removeEntry(show.id, list, id))
  }

  function changeSettings(change: Partial<PlaybackSettings>): void {
    const settings = { ...show.settings, ...change }
    // Vom neuesten Stand ausgehen: Gleichzeitig können Dateien oder Takte dazukommen.
    setShow((current) => ({ ...current, settings: { ...current.settings, ...change } }))
    attempt(() => window.api.updateSettings(show.id, settings))
  }

  function changeName(value: string): void {
    setName(value)
    if (!value.trim()) return
    setShow((current) => ({ ...current, name: value.trim() }))
    attempt(() => window.api.renameShow(show.id, value))
  }

  const mountProps = useReorder(show.items.length, 'grid', (from, to) => move('items', from, to))
  const trackProps = useReorder(show.music.length, 'column', (from, to) => move('music', from, to))
  const { settings } = show

  const Retouch = edited?.kind === 'video' ? VideoEditor : PhotoEditor

  return (
    <>
      <main
        className="editor"
        inert={edited !== undefined}
        onDragOver={(event) => carriesFiles(event) && setFileOver(true)}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFileOver(false)
        }}
        onDrop={(event) => {
          setFileOver(false)
          if (!carriesFiles(event)) return
          const files = [...event.dataTransfer.files]
          attempt(async () => applyAdded(await window.api.addDroppedFiles(show.id, files)))
        }}
      >
        <header>
          <button className="text-button back" onClick={onBack}>
            <Icon name="back" />
            Alle Diashows
          </button>
          <input
            className="title"
            aria-label="Name der Diashow"
            value={name}
            autoFocus={isNew}
            onFocus={(event) => isNew && event.target.select()}
            onChange={(event) => changeName(event.target.value)}
            onBlur={() => setName(show.name)}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
          <button
            className="button primary"
            disabled={show.items.length === 0}
            onClick={() => {
              onPlay(show, startId)
              // Das nächste Fenster soll nicht aus Versehen dasselbe Bild zeigen.
              setStartId(null)
            }}
          >
            <Icon name="play" />
            Abspielen
          </button>
        </header>

        <section className={`table ${fileOver ? 'is-target' : ''}`} aria-label="Fotos und Videos">
          {show.items.length === 0 ? (
            <div className="table-empty">
              <p>Zieh Fotos, Videos oder ganze Ordner hierher.</p>
              <button className="button" onClick={() => pick('items')}>
                Fotos und Videos auswählen
              </button>
            </div>
          ) : (
            <ol>
              {show.items.map((item, index) => {
                const { className, onKeyDown, ...reorder } = mountProps(index)
                const isStart = item.id === startId
                const toggleStart = (): void => setStartId(isStart ? null : item.id)
                return (
                  <li
                    key={item.id}
                    className={`mount ${className} ${isStart ? 'is-start' : ''}`}
                    tabIndex={0}
                    aria-label={`${index + 1}: ${item.name}. Eingabetaste wählt es als Startbild, Alt und Pfeiltasten verschieben es.`}
                    aria-current={isStart}
                    onClick={toggleStart}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget && /^(Enter| )$/.test(event.key)) {
                        event.preventDefault()
                        toggleStart()
                      } else onKeyDown?.(event)
                    }}
                    {...reorder}
                  >
                    <Mount
                      item={item}
                      position={index + 1}
                      onEdit={() => setEditedId(item.id)}
                      onRemove={() => remove('items', item.id)}
                    />
                  </li>
                )
              })}
              <li className="add">
                <button onClick={() => pick('items')}>Fotos und Videos hinzufügen</button>
              </li>
            </ol>
          )}
        </section>

        <aside>
          <section aria-labelledby="music-heading">
            <h2 id="music-heading">Musik</h2>
            {show.music.length > 0 && (
              <ol className="tracks">
                {show.music.map((track, index) => {
                  const { className, ...reorder } = trackProps(index)
                  return (
                    <li
                      key={track.id}
                      className={className}
                      tabIndex={0}
                      aria-label={`${index + 1}: ${track.name}. Mit Alt und Pfeiltasten verschieben.`}
                      {...reorder}
                    >
                      <span className="position">{index + 1}</span>
                      <span className="file-name" title={track.name}>
                        {track.name}
                        {track.missing && <span className="problem">Datei nicht gefunden</span>}
                      </span>
                      <button
                        className="remove"
                        aria-label={`${track.name} entfernen`}
                        onClick={() => remove('music', track.id)}
                      >
                        <Icon name="close" />
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
            <Slider
              label="Lautstärke"
              value={Math.round(settings.musicVolume * 100)}
              display={`${Math.round(settings.musicVolume * 100)} %`}
              min={0}
              max={100}
              step={5}
              onChange={(value) => changeSettings({ musicVolume: value / 100 })}
            />
          </section>

          <section aria-labelledby="add-music-heading">
            <h2 id="add-music-heading">Musik hinzufügen</h2>
            <YouTubeLinkInput
              busy={ytBusy}
              progress={ytProgress}
              onSubmit={(url) => pickFromYT('music', url)}
              onUpload={() => pick('music')}
            />
          </section>

          <section aria-labelledby="timing-heading">
            <h2 id="timing-heading">Ablauf</h2>
            <Slider
              label="Jedes Foto"
              info="Videos laufen bis zum Ende und ohne eigenen Ton."
              value={settings.photoSeconds}
              display={`${settings.syncToMusic ? 'etwa ' : ''}${seconds(settings.photoSeconds)}`}
              {...LIMITS.photoSeconds}
              step={1}
              onChange={(photoSeconds) => changeSettings({ photoSeconds })}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={settings.fade}
                onChange={(event) => changeSettings({ fade: event.target.checked })}
              />
              Bilder mit Übergang wechseln
            </label>
            <Slider
              label="Übergang"
              value={settings.fadeSeconds}
              display={settings.fade ? seconds(settings.fadeSeconds) : 'Aus'}
              disabled={!settings.fade}
              {...LIMITS.fadeSeconds}
              step={0.5}
              onChange={(fadeSeconds) => changeSettings({ fadeSeconds })}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={settings.repeat}
                onChange={(event) => changeSettings({ repeat: event.target.checked })}
              />
              Am Ende von vorn beginnen
            </label>
            <div className="with-info">
              <label className="check">
                <input
                  type="checkbox"
                  checked={settings.syncToMusic}
                  onChange={(event) => changeSettings({ syncToMusic: event.target.checked })}
                />
                Bilder im Takt wechseln
              </label>
              <Info>
                {show.music.length === 0
                  ? 'Füge Musik hinzu, damit die Bilder ihrem Takt folgen können.'
                  : `Bilder wechseln am Taktanfang oder wenn sich die Musik deutlich ändert${settings.fade ? ', mit höchstens 0,2 Sekunden Übergang' : ''}.`}
              </Info>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.shuffle}
                onChange={(event) => changeSettings({ shuffle: event.target.checked })}
              />
              Zufällige Reihenfolge
            </label>
          </section>
        </aside>
      </main>
      {edited && (
        <Retouch
          key={edited.id}
          showId={show.id}
          item={edited}
          attempt={attempt}
          onDone={finishEditing}
          onCancel={() => setEditedId(null)}
          onUnreadable={() => closeUnreadable(edited)}
        />
      )}
    </>
  )
}
