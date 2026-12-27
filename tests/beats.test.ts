import { describe, expect, it } from 'vitest'
import { beatGrid, nextBeat, planChange } from '../src/renderer/src/player/beatPlan'
import { ANALYSIS_RATE, detectRhythm } from '../src/renderer/src/player/beats'
import type { Rhythm } from '../src/shared/types'

/** Kleiner Trommelcomputer: Bassdrum, Snare und Hi-Hat an den angegebenen Zeiten */
function drums(
  beats: number[],
  meter: number,
  seconds: number,
  pad?: (t: number) => number
): Float32Array {
  const samples = new Float32Array(seconds * ANALYSIS_RATE)
  let seed = 1
  const noise = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const hit = (at: number, length: number, sound: (t: number) => number): void => {
    const start = Math.round(at * ANALYSIS_RATE)
    for (let i = 0; i < length * ANALYSIS_RATE && start + i < samples.length; i++) {
      samples[start + i] += sound(i / ANALYSIS_RATE)
    }
  }
  beats.forEach((beat, i) => {
    if (i % meter === 0 || (meter === 4 && i % 4 === 2)) {
      const level = i % meter === 0 ? 1 : 0.6
      hit(beat, 0.2, (t) => level * Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 18))
    } else hit(beat, 0.12, (t) => 0.5 * noise() * Math.exp(-t * 30))
    const next = beats[i + 1] ?? beat + 0.5
    hit((beat + next) / 2, 0.03, (t) => 0.15 * noise() * Math.exp(-t * 90))
  })
  if (pad) for (let i = 0; i < samples.length; i++) samples[i] += pad(i / ANALYSIS_RATE)
  return samples
}

const steady = (bpm: number, seconds: number, start = 0.4): number[] =>
  Array.from(
    { length: Math.floor(((seconds - start) * bpm) / 60) },
    (_, i) => start + (i * 60) / bpm
  )

/** Größte Abweichung der erkannten von den echten Schlägen, ohne Ein- und Ausschwingen */
const worstError = (found: number[], truth: number[]): number =>
  Math.max(
    ...found.slice(2, -2).map((beat) => Math.min(...truth.map((time) => Math.abs(time - beat))))
  )

describe('detectRhythm', () => {
  it.each([75, 100, 128, 150])('erkennt %i BPM auf den Schlag genau', (bpm) => {
    const truth = steady(bpm, 40)
    const rhythm = detectRhythm(drums(truth, 4, 40))!
    expect(Math.abs(rhythm.bpm - bpm)).toBeLessThan(1)
    expect(rhythm.meter).toBe(4)
    expect(worstError(rhythm.beats, truth)).toBeLessThan(0.03)
    const one = truth.findIndex((time) => Math.abs(time - rhythm.beats[rhythm.firstBar]) < 0.03)
    expect(one % 4).toBe(0)
  })

  it('folgt einem Tempo, das von 100 auf 130 BPM anzieht', () => {
    const truth = [0.4]
    while (truth.at(-1)! < 58) truth.push(truth.at(-1)! + 60 / (100 + truth.at(-1)! / 2))
    const rhythm = detectRhythm(drums(truth, 4, 60))!
    expect(worstError(rhythm.beats, truth)).toBeLessThan(0.04)
  })

  it('erkennt einen Walzer', () => {
    const rhythm = detectRhythm(drums(steady(110, 40), 3, 40))!
    expect(rhythm.meter).toBe(3)
  })

  it('findet die Stelle, an der ein Instrument einsetzt', () => {
    const truth = steady(120, 48)
    const entry = truth[48]
    const pad = (t: number): number =>
      t < entry ? 0 : 0.3 * (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 1320 * t))
    const rhythm = detectRhythm(drums(truth, 4, 48, pad))!
    expect(rhythm.changes.some((time) => Math.abs(time - entry) < 0.05)).toBe(true)
    expect(rhythm.changes.length).toBeLessThanOrEqual(2)
  })

  it('erfindet keinen Takt bei Rauschen, Dauerton, Stille oder sehr kurzen Stücken', () => {
    let seed = 7
    const noise = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
    const fill = (sound: (i: number) => number, seconds = 30): Float32Array =>
      Float32Array.from({ length: seconds * ANALYSIS_RATE }, (_, i) => sound(i))
    expect(detectRhythm(fill(noise))).toBeNull()
    expect(detectRhythm(fill((i) => Math.sin(i / 5)))).toBeNull()
    expect(detectRhythm(fill(() => 0))).toBeNull()
    expect(detectRhythm(fill(noise, 2))).toBeNull()
  })
})

describe('Taktplanung', () => {
  // 120 BPM, Takte alle zwei Sekunden ab 0,5
  const rhythm: Rhythm = {
    bpm: 120,
    beats: Array.from({ length: 100 }, (_, i) => i / 2),
    meter: 4,
    firstBar: 1,
    changes: [21.5]
  }

  it('wählt den Taktanfang, der der gewünschten Dauer am nächsten liegt', () => {
    expect(planChange(rhythm, 0.5, 0.5, 5, 60)).toBe(4.5)
    expect(planChange(rhythm, 0.5, 0.5, 6.4, 60)).toBe(6.5)
  })

  it('zieht einen deutlichen Wechsel in der Nähe vor', () => {
    expect(planChange(rhythm, 14.5, 14.5, 5, 60)).toBe(21.5)
    expect(planChange(rhythm, 12.5, 12.5, 5, 60)).toBe(16.5)
  })

  it('nimmt einzelne Schläge, wenn ein Takt zu lang wäre', () => {
    const times = [1]
    while (times.length < 6) times.push(planChange(rhythm, times.at(-1)!, times.at(-1)!, 1, 60)!)
    expect(times).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('nutzt das Liedende und überlässt den Rest der festen Dauer', () => {
    expect(planChange(rhythm, 50, 50, 5, 54)).toBe(54)
    expect(planChange(rhythm, 52, 52, 5, 90)).toBeNull()
  })

  it('zählt mit, wie lange das Bild schon vor dem Lied zu sehen war', () => {
    expect(planChange(rhythm, -3, 0, 5, 60)).toBe(2.5)
  })

  it('beginnt die Takte auf der erkannten Eins', () => {
    expect(beatGrid(rhythm).bars.slice(0, 3)).toEqual([0.5, 2.5, 4.5])
  })

  it('findet den nächsten Schlag nach einem Video', () => {
    expect(nextBeat(rhythm, 3.2)).toBe(3.5)
    expect(nextBeat(rhythm, 80)).toBeNull()
  })
})
