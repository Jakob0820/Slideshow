import { describe, expect, it } from 'vitest'
import { Shuffle, type Seat } from '../src/renderer/src/player/shuffle'

/** Immer dieselben Zufallszahlen, damit ein Fehler wiederholbar ist */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}
const names = (count: number): string[] => Array.from({ length: count }, (_, i) => `b${i}`)
const seeds = Array.from({ length: 200 }, (_, i) => i + 1)

/** Spielt mit mehreren Fenstern und prüft, dass die Vorschau immer stimmt. */
function run(
  shuffle: Shuffle<number>,
  windows: number,
  repeat: boolean,
  steps = 1000,
  start: string | null = null
): number[][] {
  let seats: Seat<number>[] = Array.from({ length: windows }, (_, key) => ({
    key,
    index: shuffle.start(key, key === 0 ? start : null)!,
    moves: true,
    done: false
  }))
  const seen = [seats.map((seat) => seat.index)]
  for (let i = 0; i < steps; i++) {
    const preview = shuffle.plan(seats, 1, repeat)
    const next = shuffle.advance(seats, 1, repeat)
    expect(next).toEqual(preview)
    if (!next) break
    seats = seats.map((seat, k) => ({ ...seat, index: next[k].index, done: next[k].done }))
    seen.push(seats.map((seat) => seat.index))
  }
  return seen
}

describe('Shuffle', () => {
  it('zeigt jedes Bild genau einmal und endet dann', () => {
    for (const seed of seeds) {
      const seen = run(new Shuffle<number>(names(7), () => false, seeded(seed)), 1, false).flat()
      expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
    }
  })

  it('beginnt mit dem Startbild und zeigt es nicht noch einmal', () => {
    for (const seed of seeds) {
      const shuffle = new Shuffle<number>(names(6), () => false, seeded(seed))
      const seen = run(shuffle, 1, false, 1000, 'b4').flat()
      expect(seen[0]).toBe(4)
      expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5])
    }
  })

  it('mischt wirklich, auch das erste Bild und jede Runde neu', () => {
    const orders = seeds.map((seed) =>
      run(new Shuffle<number>(names(5), () => false, seeded(seed * 7919)), 1, true, 9).flat()
    )
    expect(new Set(orders.map((order) => order[0])).size).toBe(5)
    expect(new Set(orders.map((order) => order.slice(0, 5).join())).size).toBeGreaterThan(60)
    expect(orders.some((order) => order.slice(0, 5).join() !== order.slice(5).join())).toBe(true)
  })

  it('zeigt mit Wiederholung nie zweimal hintereinander dasselbe Bild', () => {
    for (const count of [2, 3, 4, 9]) {
      for (const seed of seeds.slice(0, 40)) {
        const seen = run(
          new Shuffle<number>(names(count), () => false, seeded(seed)),
          1,
          true,
          60
        ).flat()
        const gap = Math.floor(count / 2)
        seen.forEach((index, i) => expect(seen.slice(i + 1, i + 1 + gap)).not.toContain(index))
        for (let i = 0; i + count <= seen.length; i += count) {
          expect(new Set(seen.slice(i, i + count)).size).toBe(count)
        }
      }
    }
  })

  it('verteilt die Bilder auf mehrere Fenster, ohne eines doppelt zu zeigen', () => {
    for (const seed of seeds) {
      const seen = run(new Shuffle<number>(names(8), () => false, seeded(seed)), 2, false)
      expect(seen).toHaveLength(4)
      expect(seen.flat().sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    }
    for (const seed of seeds.slice(0, 40)) {
      const seen = run(new Shuffle<number>(names(7), () => false, seeded(seed)), 3, true, 50)
      seen.forEach((shown, i) => {
        expect(new Set(shown).size).toBe(3)
        for (const index of seen[i + 1] ?? []) expect(shown).not.toContain(index)
      })
    }
  })

  it('zeigt auch dann alles, wenn es nicht auf alle Fenster aufgeht', () => {
    for (const seed of seeds) {
      const seen = run(new Shuffle<number>(names(5), () => false, seeded(seed)), 2, false)
      expect(seen).toHaveLength(3)
      expect(new Set(seen.flat()).size).toBe(5)
      for (const shown of seen) expect(new Set(shown).size).toBe(2)
    }
  })

  it('wartet am Ende auf ein Fenster, dessen Video noch läuft', () => {
    const shuffle = new Shuffle<number>(names(2), () => false, seeded(3))
    const seat = (key: number, moves: boolean, done = false): Seat<number> => ({
      key,
      moves,
      done,
      index: 0
    })
    shuffle.start(0, null)
    shuffle.start(1, null)
    const waiting = shuffle.advance([seat(0, true), seat(1, false)], 1, false)
    expect(waiting).toMatchObject([{ done: true }, { done: false }])
    expect(shuffle.advance([seat(0, true, true), seat(1, true)], 1, false)).toBeNull()
  })

  it('geht zurück und wieder vor, wie es zu sehen war', () => {
    const shuffle = new Shuffle<number>(names(6), () => false, seeded(5))
    const seat = { key: 0, index: 0, moves: true, done: false }
    const first = shuffle.start(0, null)
    const go = (direction: 1 | -1): number => shuffle.advance([seat], direction, false)![0].index
    const second = go(1)
    const third = go(1)
    expect([go(-1), go(-1), go(-1)]).toEqual([second, first, first])
    expect([go(1), go(1)]).toEqual([second, third])
    expect([first, second, third]).not.toContain(go(1))
  })

  it('überspringt defekte Dateien und endet, wenn nichts abspielbar ist', () => {
    const broken = new Set(['b1'])
    for (const seed of seeds) {
      const seen = run(
        new Shuffle<number>(names(4), (id) => broken.has(id), seeded(seed)),
        1,
        false
      )
      expect(seen.flat().sort()).toEqual([0, 2, 3])
    }
    expect(new Shuffle<number>(names(2), () => true).start(0, null)).toBeNull()
    expect(new Shuffle<number>([], () => false).start(0, null)).toBeNull()
    expect(run(new Shuffle<number>(names(1), () => false), 1, true, 3)).toEqual([
      [0],
      [0],
      [0],
      [0]
    ])
  })

  it('kommt mit mehr Fenstern als Bildern zurecht', () => {
    for (const seed of seeds) {
      const seen = run(new Shuffle<number>(names(2), () => false, seeded(seed)), 3, true, 10)
      expect(seen).toHaveLength(11)
      for (const shown of seen) expect(new Set(shown).size).toBe(2)
    }
  })

  it('übernimmt neue, entfernte und verschobene Bilder', () => {
    for (const seed of seeds) {
      const shuffle = new Shuffle<number>(names(5), () => false, seeded(seed))
      const shown = [`b${shuffle.start(0, null)}`]
      const removed = names(5).find((id) => id !== shown[0])!
      const ids = ['neu', ...names(5).filter((id) => id !== removed)].reverse()
      shuffle.update(ids)
      const seat = { key: 0, index: 0, moves: true, done: false }
      for (;;) {
        const next = shuffle.advance([seat], 1, false)
        if (!next) break
        shown.push(ids[next[0].index])
      }
      expect([...shown].sort()).toEqual([...ids].sort())
    }
  })
})
