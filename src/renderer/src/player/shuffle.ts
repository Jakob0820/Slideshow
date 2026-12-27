import type { Place } from './rotation'

/** Ein Diashow-Fenster, erkennbar an `key` */
export interface Seat<Key> extends Place {
  key: Key
}

interface Card {
  id: string
  /** Wie oft vorher schon neu gemischt wurde */
  round: number
}

interface Move<Key> extends Seat<Key> {
  /** Neu vom Stapel. null: Das Fenster steht oder blättert in dem, was es schon gezeigt hat. */
  card: Card | null
  /** Stelle im Verlauf des Fensters */
  at: number
}

/**
 * Zufällige Reihenfolge: Alle Fenster ziehen vom selben gemischten Stapel. Kein Bild kommt wieder,
 * bevor alle anderen an der Reihe waren. Danach wird neu gemischt.
 *
 * Der Stapel liegt im Voraus fest, damit das nächste Bild schon laden kann.
 */
export class Shuffle<Key> {
  private pile: Card[] = []
  private round = 0
  private rounds = 0
  /** Was zuletzt gezogen wurde, das Neueste am Ende */
  private drawn: string[] = []
  /** Was jedes Fenster gezeigt hat, damit „Zurück“ dorthin führt */
  private readonly trails = new Map<Key, { ids: string[]; at: number }>()
  private indexes = new Map<string, number>()

  constructor(
    ids: string[],
    private readonly isBroken: (id: string) => boolean,
    private readonly random: () => number = Math.random
  ) {
    this.update(ids)
  }

  /** Übernimmt hinzugefügte, entfernte und verschobene Bilder. */
  update(ids: string[]): void {
    const before = this.indexes
    this.indexes = new Map(ids.map((id, index) => [id, index]))
    const added = ids.filter((id) => !before.has(id))
    if (!added.length && before.size === ids.length) return
    if (!this.rounds) return
    this.pile = this.pile.filter(({ id, round }) => round <= this.round && this.indexes.has(id))
    this.rounds = this.round + 1
    for (const id of added) {
      const position = Math.floor(this.random() * (this.pile.length + 1))
      this.pile.splice(position, 0, { id, round: this.round })
    }
  }

  /**
   * Das erste Bild eines Fensters.
   *
   * @param id  Das gewünschte Bild. null: ein zufälliges
   * @returns null, wenn sich nichts abspielen lässt
   */
  start(key: Key, id: string | null): number | null {
    this.trails.delete(key)
    if (!this.fill(1)) return null
    const card =
      id === null
        ? this.pick(new Set(), [new Set(this.showing())])
        : (this.pile.find((other) => other.id === id && other.round <= this.round) ?? null)
    const chosen = id ?? card?.id
    if (chosen === undefined) return null
    this.trails.set(key, { ids: [chosen], at: 0 })
    this.take(card, chosen)
    return this.indexes.get(chosen) ?? null
  }

  leave(key: Key): void {
    this.trails.delete(key)
  }

  /**
   * Was ein gemeinsamer Wechsel zeigen würde. Ohne Wiederholung ist Schluss, sobald alle Bilder
   * gezeigt sind. Wartet dann noch ein Fenster, machen die anderen so lange weiter.
   *
   * @returns null, wenn die Diashow zu Ende ist
   */
  plan(seats: Seat<Key>[], direction: 1 | -1, repeat: boolean): Move<Key>[] | null {
    if (!this.fill(seats.length)) return null
    const used = new Set<Card>()
    const showing = this.showing()
    const taken = new Set(
      seats.filter((seat) => !seat.moves).flatMap((seat) => this.current(seat.key) ?? [])
    )
    const moves: Move<Key>[] = []
    for (const seat of seats) {
      const trail = this.trails.get(seat.key)
      const own = this.current(seat.key)
      if (!seat.moves) {
        moves.push({ ...seat, card: null, at: trail?.at ?? 0 })
        continue
      }
      let at = this.along(seat.key, direction)
      // Vor dem ersten Bild gibt es nichts: Es beginnt einfach neu.
      if (at === null && direction === -1 && trail && this.isPlayable(own)) at = trail.at
      if (trail && at !== null) {
        const id = trail.ids[at]
        taken.add(id)
        moves.push({ ...seat, index: this.indexes.get(id)!, card: null, at })
        continue
      }
      const self = own === undefined ? [] : [own]
      const card = this.pick(used, [
        new Set([...taken, ...showing]),
        new Set([...taken, ...self]),
        new Set(self)
      ])
      if (!card) return null
      used.add(card)
      taken.add(card.id)
      moves.push({
        ...seat,
        index: this.indexes.get(card.id)!,
        done: seat.done || (!repeat && card.round > this.round),
        card,
        at: trail?.ids.length ?? 0
      })
    }
    return direction === 1 && !repeat && moves.every((move) => move.done) ? null : moves
  }

  /** Wie `plan`, führt den Wechsel aber aus. */
  advance(seats: Seat<Key>[], direction: 1 | -1, repeat: boolean): Place[] | null {
    const moves = this.plan(seats, direction, repeat)
    for (const { key, card, at } of moves ?? []) {
      const trail = this.trails.get(key) ?? { ids: [], at: 0 }
      trail.at = at
      if (card) {
        trail.ids.push(card.id)
        this.take(card, card.id)
        if (repeat) this.round = Math.max(this.round, card.round)
      }
      this.trails.set(key, trail)
    }
    return moves
  }

  private isPlayable(id: string | undefined): boolean {
    return id !== undefined && this.indexes.has(id) && !this.isBroken(id)
  }

  private current(key: Key): string | undefined {
    const trail = this.trails.get(key)
    return trail?.ids[trail.at]
  }

  private showing(): string[] {
    return [...this.trails.keys()].flatMap((key) => this.current(key) ?? [])
  }

  /** Die nächste noch abspielbare Stelle im Verlauf eines Fensters */
  private along(key: Key, direction: 1 | -1): number | null {
    const trail = this.trails.get(key)
    if (!trail) return null
    for (let at = trail.at + direction; at >= 0 && at < trail.ids.length; at += direction) {
      if (this.isPlayable(trail.ids[at])) return at
    }
    return null
  }

  /** Die oberste Karte, die keines der unerwünschten Bilder zeigt. Notfalls gelten weniger. */
  private pick(used: Set<Card>, unwanted: Set<string>[]): Card | null {
    const free = this.pile.filter((card) => !used.has(card) && this.isPlayable(card.id))
    for (const avoid of unwanted) {
      const card = free.find(({ id }) => !avoid.has(id))
      if (card) return card
    }
    return free[0] ?? null
  }

  private take(card: Card | null, id: string): void {
    this.pile = this.pile.filter((other) => other !== card)
    this.drawn = [...this.drawn, id].slice(-this.indexes.size)
  }

  /** Mischt so viele Runden im Voraus, dass jedes Fenster sicher ein Bild findet. */
  private fill(seats: number): boolean {
    const ids = [...this.indexes.keys()].filter((id) => !this.isBroken(id))
    if (!ids.length) return false
    while (this.pile.length < (seats + 1) * ids.length) this.addRound(ids)
    return true
  }

  private addRound(ids: string[]): void {
    const mixed = [...ids]
    for (let i = mixed.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1))
      ;[mixed[i], mixed[j]] = [mixed[j], mixed[i]]
    }
    // Was am Ende der letzten Runde kam, soll nicht gleich am Anfang der nächsten wiederkommen.
    const gap = Math.floor(ids.length / 2)
    const before = [...this.drawn, ...this.pile.map(({ id }) => id)]
    const recent = new Set(before.slice(Math.max(0, before.length - gap)))
    const first = new Set(mixed.filter((id) => !recent.has(id)).slice(0, gap))
    const order = [...first, ...mixed.filter((id) => !first.has(id))]
    this.pile.push(...order.map((id) => ({ id, round: this.rounds })))
    this.rounds++
  }
}
