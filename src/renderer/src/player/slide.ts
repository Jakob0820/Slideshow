import type { MediaItem, PhotoEdit, Trim } from '../../../shared/types'
import { Backdrop } from './backdrop'
import { drawLayers, sameAspect } from './composition'
import { fileUrl } from './mediaUrl'
import { loadImage, loadLayers } from './picture'

const LOAD_TIMEOUT = 20000
/** So groß ist ein Foto, wenn das nächste Bild es abgelöst hat */
const ZOOM = 1.1

/** Unterscheidet auch verschiedene Bearbeitungen derselben Datei. */
export const versionOf = ({ id, photo, trim }: MediaItem): string =>
  JSON.stringify([id, photo, trim])

/** Eine bildschirmfüllende Ebene mit einem Foto oder Video, das sofort zu laden beginnt. */
export class Slide {
  readonly element: HTMLDivElement
  readonly video: HTMLVideoElement | null = null
  /** false, wenn sich die Datei nicht anzeigen lässt */
  readonly ready: Promise<boolean>
  /** Ob das Video am Ende angekommen ist, auch wenn die Datei noch weiterginge */
  ended = false
  onEnded: (() => void) | null = null
  onError: (() => void) | null = null
  private picture: HTMLElement | null = null
  private zoom: Animation | null = null
  private zoomStart = 1
  private disposed = false
  private stopFitting: (() => void) | null = null

  constructor(
    readonly item: MediaItem,
    /** Das Fenster, in dem das Bild erscheinen soll */
    private readonly page: Document
  ) {
    this.element = page.createElement('div')
    this.element.className = 'slide'
    if (item.missing) {
      this.ready = Promise.resolve(false)
      return
    }
    const backdrop = new Backdrop(page)
    this.element.append(backdrop.element)
    if (item.kind === 'image') {
      this.ready = this.loadPhoto(item, backdrop)
    } else {
      const video = page.createElement('video')
      this.video = video
      this.element.append(video)
      this.ready = this.loadVideo(video, backdrop, item.trim)
      video.src = fileUrl(item.id)
    }
  }

  /**
   * Vergrößert ein Foto gleichmäßig, sodass es nach dieser Zeit 110 % erreicht. Ändert sich der
   * Zeitplan unterwegs, geht es von der aktuellen Größe aus weiter.
   */
  zoomOver(seconds: number): void {
    if (!this.picture) return
    const progress = this.zoom?.effect?.getComputedTiming().progress ?? 0
    this.zoomStart += (ZOOM - this.zoomStart) * progress
    this.zoom?.cancel()
    this.zoom = this.picture.animate(
      [{ transform: `scale(${this.zoomStart})` }, { transform: `scale(${ZOOM})` }],
      { duration: Math.max(0, seconds) * 1000, fill: 'both' }
    )
  }

  pauseZoom(): void {
    this.zoom?.pause()
  }

  resumeZoom(): void {
    // play() würde einen fertigen Zoom von vorn beginnen.
    if (this.zoom?.playState === 'paused') this.zoom.play()
  }

  dispose(): void {
    this.disposed = true
    this.onEnded = this.onError = null
    this.stopFitting?.()
    this.zoom?.cancel()
    this.element.remove()
    if (this.video) {
      this.video.pause()
      this.video.removeAttribute('src')
      this.video.load()
    }
  }

  private async loadPhoto(item: MediaItem, backdrop: Backdrop): Promise<boolean> {
    const load = (id: string): Promise<HTMLImageElement | null> => loadImage(fileUrl(id), this.page)
    const pictures = item.photo ? await loadLayers(item, load) : null
    const original = item.photo ? pictures?.get(item.id) : await load(item.id)
    if (!original) return false
    // Inzwischen verworfen: Dann lohnt sich das Zeichnen nicht mehr.
    if (this.disposed) return true
    backdrop.draw(original)
    const picture = item.photo && pictures ? this.compose(item.photo, pictures) : original
    if (picture === original) original.alt = item.name
    this.picture = picture
    this.element.append(picture)
    return true
  }

  /** Zeichnet die Leinwand scharf genug für den ganzen Bildschirm und den Zoom. */
  private compose(photo: PhotoEdit, pictures: Map<string, HTMLImageElement>): HTMLCanvasElement {
    const canvas = this.page.createElement('canvas')
    const view = this.page.defaultView ?? window
    const sharpness = view.devicePixelRatio * ZOOM
    const width = Math.min(view.screen.width, view.screen.height * photo.aspect)
    canvas.width = Math.round(width * sharpness)
    canvas.height = Math.round((width * sharpness) / photo.aspect)
    canvas.className = 'composition'
    // Auf dem passenden Bildschirm darf durch Rundung kein haarfeiner Rand entstehen.
    const fit = (): void => {
      const matches = sameAspect(photo.aspect, view.innerWidth / view.innerHeight)
      canvas.style.objectFit = matches ? 'fill' : 'contain'
    }
    fit()
    view.addEventListener('resize', fit)
    this.stopFitting = () => view.removeEventListener('resize', fit)
    const context = canvas.getContext('2d')
    if (context) drawLayers(context, canvas, photo.layers, pictures)
    return canvas
  }

  private loadVideo(
    video: HTMLVideoElement,
    backdrop: Backdrop,
    trim: Trim | undefined
  ): Promise<boolean> {
    video.muted = true
    video.preload = 'auto'
    video.disablePictureInPicture = true
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(false), LOAD_TIMEOUT)
      const settle = (ok: boolean): void => {
        clearTimeout(timeout)
        resolve(ok)
      }
      const show = (): void => {
        if (video.videoWidth > 0) backdrop.follow(video)
        if (trim) this.stopAt(video, trim.end)
        settle(video.videoWidth > 0)
      }
      video.addEventListener('ended', () => this.finish())
      video.addEventListener('error', () => {
        settle(false)
        this.onError?.()
      })
      video.addEventListener(
        'canplay',
        () => {
          if (!trim?.start) return show()
          video.addEventListener('seeked', show, { once: true })
          video.currentTime = trim.start
        },
        { once: true }
      )
    })
  }

  /** Hält ein gekürztes Video beim letzten Bild vor dieser Stelle an. */
  private stopAt(video: HTMLVideoElement, end: number): void {
    let last: number | null = null
    const onFrame = (_: number, { mediaTime }: VideoFrameCallbackMetadata): void => {
      if (this.disposed) return
      const length = last === null ? 0 : mediaTime - last
      last = mediaTime
      // Das nächste Bild läge schon hinter dem Ende.
      if (mediaTime + length > end - 0.001) this.finish()
      else video.requestVideoFrameCallback(onFrame)
    }
    video.requestVideoFrameCallback(onFrame)
    // Ein verdecktes Fenster meldet keine einzelnen Bilder.
    video.addEventListener('timeupdate', () => {
      if (video.currentTime >= end) this.finish()
    })
  }

  private finish(): void {
    if (this.ended || this.disposed) return
    this.ended = true
    this.video?.pause()
    this.onEnded?.()
  }
}
