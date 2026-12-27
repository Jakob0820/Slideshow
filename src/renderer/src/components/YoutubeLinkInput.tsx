import { useState, type FormEvent, type JSX } from 'react'
import { isYouTubeUrl } from '../../../shared/youtube'
import Icon from './Icon'

interface Props {
  onSubmit: (url: string) => void
  onUpload: () => void
  busy: boolean
  progress: number | null
}

export function YouTubeLinkInput({ onSubmit, onUpload, busy, progress }: Props): JSX.Element {
  const [url, setUrl] = useState('')
  const valid = isYouTubeUrl(url)
  const percent = Math.round(progress ?? 0)

  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!valid || busy) return
    onSubmit(url.trim())
    setUrl('')
  }

  return (
    <form className="link-form" onSubmit={submit}>
      <div className="link-row">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="YouTube-Link einfügen"
          aria-label="YouTube-Link"
          disabled={busy}
        />
        <button
          className="button"
          type="button"
          aria-label="Musik hochladen"
          title="Musik hochladen"
          onClick={onUpload}
        >
          <Icon name="upload" />
        </button>
      </div>
      <div className="link-submit">
        <button className="button" type="submit" disabled={!valid || busy}>
          {busy ? 'Lädt …' : 'Hinzufügen'}
        </button>
        {busy && (
          <span role="progressbar" aria-label="Download von YouTube" aria-valuenow={percent}>
            {percent} %
          </span>
        )}
      </div>
    </form>
  )
}
