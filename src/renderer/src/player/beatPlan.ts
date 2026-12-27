import type { Rhythm } from '../../../shared/types'

/** Kürzer soll ein Bild nie zu sehen sein */
const SHORTEST = 0.3

interface Grid {
  beats: number[]
  /** Zeitpunkte, an denen ein Takt beginnt */
  bars: number[]
}

export function beatGrid({ beats, meter, firstBar }: Rhythm): Grid {
  return {
    beats,
    bars: beats.filter((_, i) => i >= firstBar && (i - firstBar) % meter === 0)
  }
}

/**
 * Sucht den Zeitpunkt im Lied, an dem das nächste Bild kommen soll.
 *
 * @param shownAt  Seit wann das Bild zu sehen ist (kann vor dem Liedanfang liegen)
 * @param now      Aktuelle Stelle im Lied
 * @param wanted   Gewünschte Anzeigedauer
 * @param end      Länge des Liedes
 * @returns null, wenn das Lied an dieser Stelle keinen passenden Moment bietet
 */
export function planChange(
  rhythm: Rhythm,
  shownAt: number,
  now: number,
  wanted: number,
  end: number
): number | null {
  const ideal = shownAt + wanted
  const nearest = (times: number[]): number | null => {
    let best: number | null = null
    for (const time of times) {
      if (time < now + SHORTEST || time < shownAt + wanted * 0.5) continue
      if (time > shownAt + wanted * 1.5) break
      if (best === null || Math.abs(time - ideal) < Math.abs(best - ideal)) best = time
    }
    return best
  }

  // Deutliche Wechsel haben Vorrang, der Übergang zum nächsten Lied gehört dazu.
  const change = nearest(Number.isFinite(end) ? [...rhythm.changes, end] : rhythm.changes)
  if (change !== null) return change
  const { beats, bars } = beatGrid(rhythm)
  // Ist ein ganzer Takt viel länger als gewünscht, zählen die einzelnen Schläge.
  const barsFit = bars.length > 1 && bars[1] - bars[0] <= wanted * 1.5
  return (barsFit ? nearest(bars) : null) ?? nearest(beats)
}

/** Der nächste Schlag, sofern er bald kommt */
export function nextBeat(rhythm: Rhythm, now: number): number | null {
  const beat = beatGrid(rhythm).beats.find((time) => time >= now)
  return beat !== undefined && beat - now <= 2 ? beat : null
}
