import type { Slideshow } from '../../../shared/types'
import { MusicPlayer } from './music'
import { findEntry, planStep, type Place, type Rotation } from './rotation'
import type { Screen } from './screen'
import { Shuffle, type Seat } from './shuffle'
import type { Slide } from './slide'

const ENDING_MS = 2000
/** Im Takt muss der Wechsel knackig sein, sonst spürt man den Schlag nicht. */
const BEAT_FADE_SECONDS = 0.2

/**
 * Gibt den Takt einer laufenden Diashow vor: Musik und Bildwechsel für alle ihre Fenster.
 * Weil alles an einer Stelle läuft, wechseln die Fenster im selben Moment.
 */
export class PlaybackEngine {
  private screens: Screen[] = []
  private readonly music: MusicPlayer
  private readonly broken = new Set<string>()
  /** null, wenn die Bilder der Reihe nach kommen */
  private shuffle: Shuffle<Screen> | null = null
  /** Nächster Wechsel nach der eingestellten Dauer */
  private timer: ReturnType<typeof setTimeout> | undefined
  /** Stelle im Lied, auf die der nächste Wechsel wartet */
  private cue: ReturnType<typeof setTimeout> | undefined
  private cueAt: number | null = null
  private cueForVideo = false
  /** Wie lange schon auf den nächsten Wechsel gewartet wird, ohne Pausen */
  private waitedFor = 0
  private waitingSince: number | null = null
  private paused = false
  private ending = false
  private disposed = false
  /** Während die Bilder für einen Wechsel noch laden */
  private changing = false
  /** Zählt Wechsel, damit ein überholter Ladevorgang nichts mehr anzeigt. */
  private turn = 0

  constructor(private show: Slideshow) {
    this.music = new MusicPlayer(show.music, show.settings.musicVolume)
    this.music.onTrackChange = (finished) => this.onTrackChange(finished)
    if (show.settings.shuffle) this.shuffle = this.newShuffle()
  }

  /** false, sobald die Diashow ausblendet */
  get canJoin(): boolean {
    return !this.ending && !this.disposed
  }

  /**
   * Nimmt ein weiteres Fenster auf. Es zeigt sofort sein erstes Bild und wechselt ab dann mit
   * allen anderen.
   *
   * @param startId  Das erste Bild. null: das erste, das noch kein Fenster zeigt, oder ein
   * zufälliges
   */
  async join(screen: Screen, startId: string | null): Promise<void> {
    if (!this.canJoin) return
    const { items } = this.show
    const shown = this.shownElsewhere(screen)
    const chosen = items.findIndex((item) => item.id === startId)
    const usable = chosen >= 0 && !this.broken.has(items[chosen].id)
    if (this.shuffle) screen.index = this.shuffle.start(screen, usable ? startId : null) ?? -1
    else {
      screen.index = usable
        ? chosen
        : (findEntry(this.rotation, chosen, 1, true, shown) ??
          findEntry(this.rotation, chosen, 1, true) ??
          -1)
    }
    this.screens.push(screen)

    const slide = await this.load(
      screen,
      () => this.has(screen),
      () => {
        const next = this.shuffle
          ? this.shuffle.start(screen, null)
          : findEntry(this.rotation, screen.index, 1, true, this.shownElsewhere(screen))
        screen.index = next ?? -1
        return next !== null
      }
    )
    if (!this.has(screen)) return
    if (!slide) {
      this.leave(screen)
      return screen.events.onEnd('nothing-playable')
    }
    if (this.ending) return slide.dispose()
    this.present(screen, slide)
    screen.events.onPausedChange(this.paused)
    if (this.isScheduled) {
      const remaining = this.remaining()
      // Käme der Wechsel gleich, wäre das ausgesuchte Bild kaum zu sehen.
      screen.hold = !slide.video && remaining < this.show.settings.photoSeconds / 2
      this.zoom(screen, remaining)
    } else if (!this.changing) this.schedule()
    this.prepare()
  }

  leave(screen: Screen): void {
    if (!this.has(screen)) return
    this.screens = this.screens.filter((other) => other !== screen)
    this.shuffle?.leave(screen)
    screen.dispose()
    if (this.ending || this.changing || !this.screens.length) return
    if (!this.isScheduled || !this.screens.some((other) => other.resting)) this.schedule()
    this.prepare()
  }

  /** Übernimmt Änderungen aus dem Editor, während die Diashow läuft. */
  update(show: Slideshow): void {
    if (this.disposed) return
    const before = this.show
    this.show = show
    for (const screen of this.screens) {
      const id = before.items[screen.index]?.id
      const index = show.items.findIndex((item) => item.id === id)
      // Nach einem entfernten Bild geht es mit dem weiter, das an seine Stelle gerückt ist.
      screen.index = index >= 0 ? index : Math.min(screen.index, show.items.length) - 1
      if (index >= 0 && screen.slide) screen.events.onSlide(index, show.items.length)
    }
    this.updateShuffle()
    this.music.setVolume(show.settings.musicVolume)
    this.music.update(show.music)
    const { photoSeconds, syncToMusic, fade } = before.settings
    const newTiming =
      photoSeconds !== show.settings.photoSeconds ||
      syncToMusic !== show.settings.syncToMusic ||
      fade !== show.settings.fade
    if (newTiming && this.isScheduled) this.schedule()
    if (!this.changing && !this.ending) this.prepare()
  }

  next(): void {
    void this.step(1, this.showing)
  }

  previous(): void {
    void this.step(-1, this.showing)
  }

  togglePause(): void {
    if (this.ending) return
    this.paused = !this.paused
    if (this.paused) {
      this.stopClock()
      clearTimeout(this.timer)
      clearTimeout(this.cue)
      for (const screen of this.screens) screen.pause()
      this.music.pause()
    } else {
      for (const screen of this.screens) screen.resume()
      if (this.showing.length) this.music.play()
      if (this.cueAt !== null) {
        this.startClock()
        this.watchCue()
      } else if (!this.changing) this.schedule()
    }
    for (const screen of this.screens) screen.events.onPausedChange(this.paused)
  }

  dispose(): void {
    this.disposed = true
    this.turn++
    this.clearSchedule()
    this.music.dispose()
    for (const screen of this.screens) screen.dispose()
    this.screens = []
  }

  /** Wechselt das Bild in allen übergebenen Fenstern gleichzeitig. */
  private async step(direction: 1 | -1, movers: Screen[]): Promise<void> {
    if (!this.canJoin) return
    const turn = ++this.turn
    this.clearSchedule()
    this.stopClock()
    this.waitedFor = 0
    for (const screen of this.screens) screen.hold = false

    if (!this.advance(direction, movers)) return this.finish()
    for (const screen of movers) {
      screen.resting = false
      // Das alte Video darf nicht noch einmal weiterschalten, während das nächste lädt.
      if (screen.slide) screen.slide.onEnded = screen.slide.onError = null
    }

    this.changing = true
    let over = false
    const slides = await Promise.all(
      movers.map((screen) =>
        this.load(
          screen,
          () => turn === this.turn && this.has(screen),
          () => {
            if (this.advance(direction, [screen])) return true
            over = true
            return false
          }
        )
      )
    )
    const overtaken = turn !== this.turn
    if (!overtaken) this.changing = false
    movers.forEach((screen, i) => {
      const slide = slides[i]
      if (!slide) return
      if (!this.has(screen)) slide.dispose()
      else if (overtaken || over) screen.keep(slide)
      else this.present(screen, slide)
    })
    if (overtaken) return
    if (over) return this.finish()
    this.schedule()
    this.prepare()
  }

  /** Rückt sofort weiter, damit schnelles Blättern keinen Tastendruck verschluckt. */
  private advance(direction: 1 | -1, movers: Screen[]): boolean {
    const { repeat } = this.show.settings
    const plan = this.shuffle
      ? this.shuffle.advance(this.seats(movers), direction, repeat)
      : planStep(this.rotation, this.seats(movers), direction)
    if (!plan) return false
    this.screens.forEach((screen, i) => {
      screen.index = plan[i].index
      screen.done = plan[i].done
    })
    return true
  }

  /** Lädt das Bild eines Fensters und weicht bei defekten Dateien auf das nächste aus. */
  private async load(
    screen: Screen,
    isCurrent: () => boolean,
    skip: () => boolean
  ): Promise<Slide | null> {
    for (;;) {
      const item = this.show.items[screen.index]
      if (!item) return null
      const slide = screen.take(item)
      const ok = await slide.ready
      if (!ok) this.broken.add(item.id)
      if (!isCurrent()) {
        if (ok && this.has(screen)) screen.keep(slide)
        else slide.dispose()
        return null
      }
      if (ok) return slide
      slide.dispose()
      if (!skip()) return null
    }
  }

  private present(screen: Screen, slide: Slide): void {
    const { fade, photoSeconds } = this.show.settings
    // Das erste Bild blendet auch im Takt in Ruhe auf.
    const fadeSeconds = fade && !screen.slide ? this.show.settings.fadeSeconds : this.fadeSeconds
    // Bei sehr kurzer Anzeigedauer bleibt so noch etwas vom Bild übrig.
    screen.show(slide, Math.min(fadeSeconds, photoSeconds * 0.8))

    const { video } = slide
    screen.resting = !video
    if (video) {
      slide.onEnded = () => {
        screen.resting = true
        // Läuft schon eine Uhr, wartet das letzte Bild des Videos auf den gemeinsamen Wechsel.
        if (!this.changing && !this.isScheduled) this.schedule()
        this.prepare()
      }
      slide.onError = () => {
        this.broken.add(slide.item.id)
        void this.step(1, [screen])
      }
    }
    if (this.paused) screen.settle()
    else {
      screen.playVideo()
      this.music.play()
    }
    screen.events.onSlide(screen.index, this.show.items.length)
  }

  /** Legt den nächsten gemeinsamen Wechsel fest: im Takt oder nach der eingestellten Dauer. */
  private schedule(): void {
    this.clearSchedule()
    if (!this.canJoin) return
    const resting = this.screens.filter((screen) => screen.resting)
    if (!resting.length) {
      this.stopClock()
      this.waitedFor = 0
      return
    }
    if (!this.paused) this.startClock()

    if (resting.every((screen) => screen.slide?.video)) {
      if (this.paused) return
      // Das letzte Bild des Videos bleibt bis zum nächsten Schlag, statt daneben zu wechseln.
      this.cueForVideo = true
      this.cueAt = this.synced ? this.music.nextBeat(this.fadeSeconds / 2) : null
      if (this.cueAt === null) return void this.step(1, this.due)
    } else if (this.synced) {
      this.cueAt = this.music.planChange(this.waited(), this.show.settings.photoSeconds)
    }

    const remaining = this.remaining()
    for (const screen of resting) this.zoom(screen, remaining)
    if (this.cueAt !== null) this.watchCue()
    else if (!this.paused) {
      this.timer = setTimeout(
        () => {
          this.timer = undefined
          void this.step(1, this.due)
        },
        Math.max(0, remaining) * 1000
      )
    }
  }

  private clearSchedule(): void {
    clearTimeout(this.timer)
    clearTimeout(this.cue)
    this.timer = undefined
    this.cueAt = null
    this.cueForVideo = false
  }

  private get isScheduled(): boolean {
    // In der Pause steht der Zeitplan still, gilt aber weiter.
    return this.timer !== undefined || this.cueAt !== null
  }

  /** Sekunden, bis der nächste Wechsel beginnt */
  private remaining(): number {
    if (this.cueAt === null) return this.show.settings.photoSeconds - this.waited()
    // Die Mitte der Überblendung soll auf den Schlag fallen.
    return this.cueAt - this.fadeSeconds / 2 - this.music.position
  }

  /**
   * Richtet sich nach der Stelle im Lied statt nach der Uhr. So bleiben die Wechsel im Takt,
   * auch wenn die Musik verspätet anläuft oder pausiert.
   */
  private watchCue(): void {
    clearTimeout(this.cue)
    if (this.cueAt === null || this.paused) return
    const remaining = this.remaining()
    // Bleibt die Musik hängen, läuft die Diashow trotzdem weiter.
    const stuck = this.waited() > this.show.settings.photoSeconds * 1.5 + 3
    if (remaining <= 0.004 || stuck) return void this.step(1, this.due)
    this.cue = setTimeout(() => this.watchCue(), Math.min(250, remaining * 1000))
  }

  /** Der Zoom läuft weiter, bis das Foto ganz überblendet ist, sonst stünde es kurz still. */
  private zoom(screen: Screen, remaining: number): void {
    const isLast = !this.upcoming(this.due)
    const wait = screen.hold ? this.show.settings.photoSeconds : 0
    screen.slide?.zoomOver(remaining + wait + (isLast ? ENDING_MS / 1000 : this.fadeSeconds))
    if (this.paused) screen.slide?.pauseZoom()
  }

  private onTrackChange(finished: boolean): void {
    if (this.changing || !this.screens.some((screen) => screen.resting)) return
    // Der Wechsel zum nächsten Lied war selbst der erwartete Moment.
    if (this.cueAt !== null && (finished || this.cueForVideo)) void this.step(1, this.due)
    // Das neue Lied gibt ab jetzt den Takt vor.
    else this.schedule()
  }

  /** Lädt voraus, was beim nächsten Wechsel kommt, egal ob laufende Videos bis dahin enden. */
  private prepare(): void {
    const plans = [this.due, this.showing].map((movers) => this.upcoming(movers))
    this.screens.forEach((screen, i) => {
      if (!screen.slide) return
      const next = plans.flatMap((plan) =>
        plan && (plan[i].index !== screen.index || this.show.items.length === 1)
          ? [this.show.items[plan[i].index]]
          : []
      )
      screen.prepare(next)
    })
  }

  private finish(): void {
    this.ending = true
    this.clearSchedule()
    this.music.fadeOut(ENDING_MS)
    for (const screen of this.screens) screen.fadeOut(ENDING_MS)
    setTimeout(() => {
      for (const screen of [...this.screens]) screen.events.onEnd('finished')
    }, ENDING_MS)
  }

  private updateShuffle(): void {
    const { items, settings } = this.show
    if (!settings.shuffle) this.shuffle = null
    else if (this.shuffle) this.shuffle.update(items.map((item) => item.id))
    else {
      this.shuffle = this.newShuffle()
      for (const screen of this.screens) {
        screen.done = false
        // Was gerade zu sehen ist oder lädt, soll nicht gleich noch einmal kommen.
        const item = this.changing ? items[screen.index] : screen.slide?.item
        if (item && items.some(({ id }) => id === item.id)) this.shuffle.start(screen, item.id)
      }
    }
  }

  private newShuffle(): Shuffle<Screen> {
    return new Shuffle(
      this.show.items.map((item) => item.id),
      (id) => this.broken.has(id)
    )
  }

  private get rotation(): Rotation {
    const { items, settings } = this.show
    return {
      length: items.length,
      repeat: settings.repeat,
      isBroken: (index) => this.broken.has(items[index].id)
    }
  }

  /** Was der nächste Wechsel zeigen wird. null: Dann endet die Diashow. */
  private upcoming(movers: Screen[]): Place[] | null {
    const seats = this.seats(movers)
    return this.shuffle
      ? this.shuffle.plan(seats, 1, this.show.settings.repeat)
      : planStep(this.rotation, seats, 1)
  }

  private seats(movers: Screen[]): Seat<Screen>[] {
    return this.screens.map((screen) => ({
      key: screen,
      index: screen.index,
      done: screen.done,
      moves: movers.includes(screen)
    }))
  }

  private shownElsewhere(screen: Screen): Set<number> {
    return new Set(this.screens.filter((other) => other !== screen).map((other) => other.index))
  }

  private has(screen: Screen): boolean {
    return this.screens.includes(screen)
  }

  /** Fenster, die schon ein Bild zeigen */
  private get showing(): Screen[] {
    return this.screens.filter((screen) => screen.slide)
  }

  /** Fenster, die beim nächsten Wechsel an der Reihe sind */
  private get due(): Screen[] {
    return this.screens.filter((screen) => screen.resting && !screen.hold)
  }

  private get synced(): boolean {
    return this.show.settings.syncToMusic && this.music.hasRhythm
  }

  private get fadeSeconds(): number {
    const { fade, fadeSeconds } = this.show.settings
    if (!fade) return 0
    return this.synced ? Math.min(BEAT_FADE_SECONDS, fadeSeconds) : fadeSeconds
  }

  private startClock(): void {
    this.waitingSince ??= performance.now()
  }

  private stopClock(): void {
    this.waitedFor = this.waited()
    this.waitingSince = null
  }

  private waited(): number {
    const running = this.waitingSince === null ? 0 : performance.now() - this.waitingSince
    return this.waitedFor + running / 1000
  }
}
