/** Bestimmt die Reihenfolge und lässt nicht abspielbare Einträge aus. */
export class Sequencer {
  private index = -1
  private readonly broken = new Set<number>()

  constructor(
    private readonly length: number,
    private readonly repeat: boolean
  ) {}

  /** -1, solange noch nichts gezeigt wurde */
  get current(): number {
    return this.index
  }

  /** Nächster abspielbarer Eintrag in dieser Richtung, null am Ende */
  peek(direction: 1 | -1): number | null {
    for (let step = 1; step <= this.length; step++) {
      let candidate = this.index + direction * step
      if (this.repeat) candidate = ((candidate % this.length) + this.length) % this.length
      else if (candidate < 0 || candidate >= this.length) return null
      if (!this.broken.has(candidate)) return candidate
    }
    return null
  }

  moveTo(index: number): void {
    this.index = index
  }

  markBroken(index: number): void {
    this.broken.add(index)
  }

  isBroken(index: number): boolean {
    return this.broken.has(index)
  }
}
