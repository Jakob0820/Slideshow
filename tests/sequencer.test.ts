import { describe, expect, it } from 'vitest'
import { Sequencer } from '../src/renderer/src/player/sequencer'

function playAll(sequencer: Sequencer, steps: number): (number | null)[] {
  return Array.from({ length: steps }, () => {
    const next = sequencer.peek(1)
    if (next !== null) sequencer.moveTo(next)
    return next
  })
}

describe('Sequencer', () => {
  it('spielt der Reihe nach und hört am Ende auf', () => {
    expect(playAll(new Sequencer(3, false), 4)).toEqual([0, 1, 2, null])
  })

  it('beginnt mit Wiederholung von vorn, auch bei nur einem Eintrag', () => {
    expect(playAll(new Sequencer(3, true), 5)).toEqual([0, 1, 2, 0, 1])
    expect(playAll(new Sequencer(1, true), 3)).toEqual([0, 0, 0])
  })

  it('geht zurück, vor den ersten Eintrag nur mit Wiederholung', () => {
    const once = new Sequencer(3, false)
    once.moveTo(1)
    expect(once.peek(-1)).toBe(0)
    once.moveTo(0)
    expect(once.peek(-1)).toBeNull()

    const loop = new Sequencer(3, true)
    loop.moveTo(0)
    expect(loop.peek(-1)).toBe(2)
  })

  it('überspringt defekte Einträge in beide Richtungen', () => {
    const sequencer = new Sequencer(4, false)
    sequencer.markBroken(1)
    sequencer.markBroken(3)
    expect(playAll(sequencer, 3)).toEqual([0, 2, null])
    expect(sequencer.peek(-1)).toBe(0)
  })

  it('endet, wenn nichts abspielbar oder die Liste leer ist', () => {
    const broken = new Sequencer(2, true)
    broken.markBroken(0)
    broken.markBroken(1)
    expect(broken.peek(1)).toBeNull()
    expect(new Sequencer(0, true).peek(1)).toBeNull()
  })
})
