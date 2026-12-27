const WIDTH = 160
const HEIGHT = 90
const BLUR = 5
/** Etwas dunkler, damit sich das eigentliche Bild abhebt */
const BRIGHTNESS = 0.75

/**
 * Das verschwommene Bild hinter einem Foto oder Video, das den Bildschirm nicht ganz füllt. Es wird
 * winzig gezeichnet und vom Browser vergrößert. So bleibt es auch bei Videos flüssig.
 */
export class Backdrop {
  readonly element: HTMLCanvasElement
  private readonly context: CanvasRenderingContext2D | null

  constructor(page: Document) {
    this.element = page.createElement('canvas')
    this.element.className = 'backdrop'
    this.element.width = WIDTH
    this.element.height = HEIGHT
    this.context = this.element.getContext('2d', { alpha: false })
    if (!this.context) return
    this.context.filter = `blur(${BLUR}px) brightness(${BRIGHTNESS})`
    this.context.imageSmoothingQuality = 'medium'
  }

  draw(source: HTMLImageElement | HTMLVideoElement): void {
    const isVideo = 'videoWidth' in source
    const width = isVideo ? source.videoWidth : source.naturalWidth
    const height = isVideo ? source.videoHeight : source.naturalHeight
    if (!this.context || !width || !height) return
    // Der Überstand hält den unscharfen Rand des Bildes außerhalb der Fläche.
    const margin = BLUR * 3
    const scale = Math.max((WIDTH + 2 * margin) / width, (HEIGHT + 2 * margin) / height)
    const w = width * scale
    const h = height * scale
    this.context.drawImage(source, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h)
  }

  /** Zeichnet jedes neue Bild des Videos mit. */
  follow(video: HTMLVideoElement): void {
    this.draw(video)
    video.requestVideoFrameCallback(() => this.follow(video))
  }
}
