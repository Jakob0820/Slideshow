import { describe, expect, it } from 'vitest'
import { planStep, type Place, type Rotation } from '../src/renderer/src/player/rotation'

const rotation = (length: number, repeat = false, broken: number[] = []): Rotation => ({
  length,
  repeat,
  isBroken: (index) => broken.includes(index)
})
const at = (index: number, moves = true): Place => ({ index, moves, done: false })
const indexes = (places: Place[] | null): number[] | undefined => places?.map((p) => p.index)

/** Was die Fenster nacheinander zeigen, bis zum Ende oder höchstens `steps` Wechsel lang */
function run(setup: Rotation, start: number[], steps = 100): number[][] {
  let places: Place[] | null = start.map((index) => at(index))
  const seen = [start]
  for (let i = 0; i < steps; i++) {
    places = planStep(setup, places, 1)
    if (!places) break
    seen.push(places.map((place) => place.index))
  }
  return seen
}

describe('planStep', () => {
  it('spielt mit einem Fenster ab dem Startbild bis zum Ende', () => {
    expect(run(rotation(5), [2])).toEqual([[2], [3], [4]])
  })

  it('lässt zwei Fenster mit gleichem Abstand durchlaufen, bis jedes am Ende war', () => {
    expect(run(rotation(4), [0, 2])).toEqual([
      [0, 2],
      [1, 3],
      [2, 0],
      [3, 1]
    ])
  })

  it('läuft mit Wiederholung endlos und zeigt nie zweimal dasselbe', () => {
    const seen = run(rotation(5, true, [1]), [0, 3, 4], 40)
    expect(seen).toHaveLength(41)
    for (const shown of seen) expect(new Set(shown).size).toBe(3)
    expect(seen.flat()).not.toContain(1)
  })

  it('trennt Fenster, die mit demselben Bild begonnen haben', () => {
    expect(indexes(planStep(rotation(6), [at(2), at(2)], 1))).toEqual([3, 4])
  })

  it('überspringt, was ein wartendes Fenster noch zeigt', () => {
    expect(indexes(planStep(rotation(6), [at(1), at(2, false)], 1))).toEqual([3, 2])
  })

  it('endet erst, wenn auch das wartende Fenster fertig ist', () => {
    const waiting = planStep(rotation(3), [at(1), at(2, false)], 1)
    expect(waiting).toMatchObject([
      { index: 0, done: true },
      { index: 2, done: false }
    ])
    expect(
      planStep(
        rotation(3),
        waiting!.map((p) => ({ ...p, moves: true })),
        1
      )
    ).toBeNull()
  })

  it('kommt mit mehr Fenstern als Bildern zurecht', () => {
    expect(indexes(planStep(rotation(2, true), [at(0), at(1), at(0)], 1))).toEqual([1, 0, 1])
    expect(indexes(planStep(rotation(1, true), [at(0), at(0)], 1))).toEqual([0, 0])
  })

  it('geht zurück, allein nur bis zum ersten Bild', () => {
    expect(indexes(planStep(rotation(4), [at(0)], -1))).toEqual([0])
    expect(indexes(planStep(rotation(4, false, [0]), [at(1)], -1))).toEqual([1])
    expect(indexes(planStep(rotation(4), [at(0), at(2)], -1))).toEqual([3, 1])
  })

  it('endet, wenn nichts abspielbar ist', () => {
    expect(planStep(rotation(2, true, [0, 1]), [at(0)], 1)).toBeNull()
    expect(planStep(rotation(0, true), [at(-1)], 1)).toBeNull()
  })
})
