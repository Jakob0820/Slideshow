import type { MediaItem } from '../../../shared/types'
import { Slide, versionOf } from './slide'

export interface ScreenEvents {
  onSlide(index: number, count: number): void
  onPausedChange(paused: boolean): void
  onEnd(reason: 'finished' | 'nothing-playable'): void
}

/** Die Bilder eines Diashow-Fensters. Wann sie wechseln, bestimmt die PlaybackEngine. */
export class Screen {
  /** Eintrag, der zu sehen ist oder gerade lädt */
  index = -1
  done = false
  /** Ob ein stehendes Bild auf den Wechsel wartet: ein Foto oder das Ende eines Videos */
  resting = false
  /** Lässt den nächsten Wechsel aus, weil das Bild gerade erst erschienen ist */
  hold = false
  /** Unterste zuerst. Während einer Überblendung liegen hier zwei. */
  private visible: Slide[] = []
  private fade: Animation | null = null
  /** Nach versionOf, damit eine neue Bearbeitung neu geladen wird */
  private readonly prepared = new Map<string, Slide>()

  constructor(
    private readonly stage: HTMLElement,
    readonly events: ScreenEvents
  ) {}

  /** Das oberste Bild */
  get slide(): Slide | undefined {
    return this.visible.at(-1)
  }

  show(slide: Slide, fadeSeconds: number): void {
    this.settle()
    const older = [...this.visible]
    this.visible.push(slide)
    this.stage.append(slide.element)
    this.fade = slide.element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: fadeSeconds * 1000,
      fill: 'both'
    })
    this.fade.onfinish = () => this.remove(older)
  }

  fadeOut(milliseconds: number): void {
    this.settle()
    this.slide?.element.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: milliseconds,
      fill: 'both'
    })
  }

  /** Beendet eine laufende Überblendung sofort. */
  settle(): void {
    if (this.fade) {
      this.fade.onfinish = null
      this.fade.finish()
      this.fade = null
    }
    this.remove(this.visible.slice(0, -1))
  }

  pause(): void {
    this.fade?.pause()
    for (const slide of this.visible) slide.pauseZoom()
    this.slide?.video?.pause()
  }

  resume(): void {
    if (this.fade?.playState === 'paused') this.fade.play()
    for (const slide of this.visible) slide.resumeZoom()
    this.playVideo()
  }

  playVideo(): void {
    const { video, ended } = this.slide ?? {}
    // Wird das Abspielen durch Pause unterbrochen, ist das kein Fehler.
    if (video && !ended) video.play().catch(() => {})
  }

  take(item: MediaItem): Slide {
    const version = versionOf(item)
    const slide = this.prepared.get(version) ?? new Slide(item, this.stage.ownerDocument)
    this.prepared.delete(version)
    return slide
  }

  /** Hebt ein fertig geladenes Bild auf, das doch noch nicht gebraucht wird. */
  keep(slide: Slide): void {
    const version = versionOf(slide.item)
    if (this.prepared.has(version)) slide.dispose()
    else this.prepared.set(version, slide)
  }

  /** Lädt genau diese Einträge im Voraus. */
  prepare(items: MediaItem[]): void {
    const wanted = new Map(items.map((item) => [versionOf(item), item]))
    for (const [version, slide] of this.prepared) {
      if (wanted.has(version)) continue
      slide.dispose()
      this.prepared.delete(version)
    }
    for (const [version, item] of wanted) {
      if (!this.prepared.has(version)) {
        this.prepared.set(version, new Slide(item, this.stage.ownerDocument))
      }
    }
  }

  dispose(): void {
    if (this.fade) this.fade.onfinish = null
    this.fade?.cancel()
    for (const slide of [...this.visible, ...this.prepared.values()]) slide.dispose()
    this.visible = []
    this.prepared.clear()
  }

  private remove(slides: Slide[]): void {
    for (const slide of slides) slide.dispose()
    this.visible = this.visible.filter((slide) => !slides.includes(slide))
  }
}
