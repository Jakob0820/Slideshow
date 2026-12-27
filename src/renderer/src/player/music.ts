import type { MusicTrack } from '../../../shared/types'
import { knownRhythm } from './analyzer'
import { nextBeat, planChange } from './beatPlan'
import { fileUrl } from './mediaUrl'
import { Sequencer } from './sequencer'

/** Spielt alle Musikstücke der Reihe nach und beginnt danach von vorn. */
export class MusicPlayer {
  private readonly audio = new Audio()
  private order: Sequencer
  private fade: ReturnType<typeof setInterval> | undefined
  private paused = true

  /** Wird beim Wechsel zu einem anderen Lied aufgerufen. false: Das Lied war defekt. */
  onTrackChange: ((finished: boolean) => void) | null = null

  constructor(
    private tracks: MusicTrack[],
    volume: number
  ) {
    this.order = new Sequencer(tracks.length, true)
    tracks.forEach((track, index) => track.missing && this.order.markBroken(index))
    this.audio.volume = volume
    this.audio.onended = () => this.next(true)
    this.audio.onerror = () => {
      if (!this.audio.hasAttribute('src')) return
      this.order.markBroken(this.order.current)
      this.next(false)
    }
    this.next(false)
  }

  play(): void {
    this.paused = false
    // Fehler beim Laden behandelt onerror.
    if (this.audio.src) this.audio.play().catch(() => {})
  }

  pause(): void {
    this.paused = true
    this.audio.pause()
  }

  /** Übernimmt eine geänderte Liste, ohne das laufende Lied zu unterbrechen. */
  update(tracks: MusicTrack[]): void {
    const before = this.tracks
    this.tracks = tracks
    const isSame = tracks.length === before.length && tracks.every((t, i) => t.id === before[i].id)
    if (isSame) return
    const current = before[this.order.current]?.id
    const broken = before.filter((_, i) => this.order.isBroken(i)).map((track) => track.id)
    this.order = new Sequencer(tracks.length, true)
    tracks.forEach((track, i) => {
      if (track.missing || broken.includes(track.id)) this.order.markBroken(i)
    })
    const index = tracks.findIndex((track) => track.id === current)
    if (index >= 0 && this.audio.hasAttribute('src')) this.order.moveTo(index)
    else this.next(false)
  }

  /** Stelle im laufenden Lied in Sekunden */
  get position(): number {
    return this.audio.currentTime
  }

  /** Ob das laufende Lied einen erkannten Takt hat */
  get hasRhythm(): boolean {
    return this.rhythm !== null
  }

  /** Stelle im Lied, an der das nächste Bild kommen soll. null: Lied gibt nichts vor */
  planChange(shownFor: number, wanted: number): number | null {
    const now = this.position
    return this.rhythm && planChange(this.rhythm, now - shownFor, now, wanted, this.audio.duration)
  }

  nextBeat(delay: number): number | null {
    return this.rhythm && nextBeat(this.rhythm, this.position + delay)
  }

  private get rhythm(): ReturnType<typeof knownRhythm> {
    const track = this.audio.src ? this.tracks[this.order.current] : undefined
    return track ? knownRhythm(track) : null
  }

  setVolume(volume: number): void {
    // Das Ausblenden am Schluss soll nicht wieder laut werden.
    if (this.fade === undefined) this.audio.volume = volume
  }

  fadeOut(milliseconds: number): void {
    const from = this.audio.volume
    const startedAt = performance.now()
    clearInterval(this.fade)
    this.fade = setInterval(() => {
      const progress = Math.min(1, (performance.now() - startedAt) / milliseconds)
      this.audio.volume = from * (1 - progress)
      if (progress === 1) clearInterval(this.fade)
    }, 30)
  }

  dispose(): void {
    this.onTrackChange = null
    clearInterval(this.fade)
    this.audio.onended = this.audio.onerror = null
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
  }

  private next(finished: boolean): void {
    const index = this.order.peek(1)
    if (index === null) {
      this.audio.removeAttribute('src')
      this.audio.load()
      this.onTrackChange?.(finished)
      return
    }
    this.order.moveTo(index)
    this.audio.src = fileUrl(this.tracks[index].id)
    if (!this.paused) this.play()
    this.onTrackChange?.(finished)
  }
}
