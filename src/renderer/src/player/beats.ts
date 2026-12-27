import type { Rhythm } from '../../../shared/types'

/** Abtastrate, mit der Lieder analysiert werden. Für Schlagzeug und Bass reicht das. */
export const ANALYSIS_RATE = 11025

const WINDOW = 512
const HOP = 110
const FRAMES_PER_SECOND = ANALYSIS_RATE / HOP
const BANDS = 24
/** Bereiche von Bass und Bassdrum, etwa bis 200 Hz */
const LOW_BANDS = 7
/** Ab hier klingen Snare und Klatschen, etwa ab 1,3 kHz */
const SNARE_BAND = 17
const MIN_BPM = 60
const MAX_BPM = 200
/** Wie stark die Schläge am ermittelten Tempo festhalten */
const TIGHTNESS = 200
/** Darunter gilt ein Lied als „ohne klaren Takt“. An echter Musik eingestellt. */
const MIN_CONFIDENCE = 0.2

const mean = (values: ArrayLike<number>, from = 0, to = values.length): number => {
  let sum = 0
  for (let i = from; i < to; i++) sum += values[i]
  return to > from ? sum / (to - from) : 0
}

/** Betragsspektrum über eine FFT; `re` und `im` werden dabei überschrieben. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const swap = re[i]
      re[i] = re[j]
      re[j] = swap
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    for (let k = 0; k < half; k++) {
      const angle = (-2 * Math.PI * k) / size
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      for (let i = k; i < n; i += size) {
        const j = i + half
        const x = re[j] * cos - im[j] * sin
        const y = re[j] * sin + im[j] * cos
        re[j] = re[i] - x
        im[j] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
  }
}

/** Lautstärke in 24 Tonhöhenbereichen, etwa hundertmal pro Sekunde */
function bandLevels(samples: Float32Array): Float32Array[] {
  let energy = 0
  for (let i = 0; i < samples.length; i++) energy += samples[i] * samples[i]
  const loudness = Math.sqrt(energy / samples.length) || 1

  const edges = Array.from({ length: BANDS + 1 }, (_, i) =>
    Math.round((40 * Math.pow(5000 / 40, i / BANDS) * WINDOW) / ANALYSIS_RATE)
  )
  // Tiefe Bereiche liegen enger als eine FFT-Stufe: Jeder bekommt mindestens eine eigene.
  for (let i = 1; i <= BANDS; i++) edges[i] = Math.max(edges[i], edges[i - 1] + 1)

  const hann = Float64Array.from(
    { length: WINDOW },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW)
  )
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  const count = Math.max(0, Math.floor((samples.length - WINDOW) / HOP) + 1)
  const frames: Float32Array[] = []
  for (let frame = 0; frame < count; frame++) {
    for (let i = 0; i < WINDOW; i++) re[i] = (samples[frame * HOP + i] / loudness) * hann[i]
    im.fill(0)
    fft(re, im)
    const levels = new Float32Array(BANDS)
    for (let band = 0; band < BANDS; band++) {
      let sum = 0
      for (let bin = edges[band]; bin < edges[band + 1]; bin++) sum += Math.hypot(re[bin], im[bin])
      levels[band] = Math.log1p(sum / (edges[band + 1] - edges[band]))
    }
    frames.push(levels)
  }
  return frames
}

/** Wie stark in jedem Moment neue Klänge einsetzen, auf Streuung 1 gebracht */
function onsetCurve(levels: Float32Array[], from = 0, to = BANDS): Float32Array {
  const raw = new Float32Array(levels.length)
  for (let i = 2; i < levels.length; i++) {
    let rise = 0
    for (let band = from; band < to; band++) {
      rise += Math.max(0, levels[i][band] - levels[i - 2][band])
    }
    raw[i] = rise
  }
  // Örtlichen Durchschnitt abziehen, damit leise Stellen genauso zählen wie laute.
  const reach = Math.round(FRAMES_PER_SECOND / 2)
  const curve = new Float32Array(raw.length)
  let sum = 0
  for (let i = 0; i < Math.min(reach, raw.length); i++) sum += raw[i]
  for (let i = 0; i < raw.length; i++) {
    if (i + reach < raw.length) sum += raw[i + reach]
    if (i - reach - 1 >= 0) sum -= raw[i - reach - 1]
    const size = Math.min(raw.length - 1, i + reach) - Math.max(0, i - reach) + 1
    curve[i] = Math.max(0, raw[i] - sum / size)
  }
  const spread = Math.sqrt(mean(curve.map((value) => value * value)))
  // Bei einem Dauerton bleibt nur Messrauschen übrig, das darf nicht zum Takt werden.
  return spread > 0.05 ? curve.map((value) => value / spread) : curve.fill(0)
}

/**
 * Sucht für jeden Abschnitt des Liedes den Abstand der Schläge. Der Weg durch alle Abschnitte
 * wird gemeinsam gewählt, damit das Tempo gleiten, aber nicht springen kann.
 */
function trackTempo(onsets: Float32Array): { periodAt(frame: number): number; confidence: number } {
  const shortest = Math.floor((60 * FRAMES_PER_SECOND) / MAX_BPM)
  const longest = Math.ceil((60 * FRAMES_PER_SECOND) / MIN_BPM)
  const lags = longest - shortest + 1
  const size = Math.min(onsets.length, Math.round(12 * FRAMES_PER_SECOND))
  const step = Math.round(3 * FRAMES_PER_SECOND)
  const windows = Math.max(1, Math.floor((onsets.length - size) / step) + 1)

  const strength: Float32Array[] = []
  for (let w = 0; w < windows; w++) {
    const start = w * step
    const average = mean(onsets, start, start + size)
    const correlation = (lag: number): number => {
      let sum = 0
      for (let i = start; i + lag < start + size; i++) {
        sum += (onsets[i] - average) * (onsets[i + lag] - average)
      }
      return sum / (size - lag)
    }
    const zero = correlation(0) || 1
    const at = Float32Array.from({ length: longest * 4 + 3 }, (_, lag) =>
      lag >= shortest / 2 - 1 && lag < size / 2 ? correlation(lag) / zero : 0
    )
    const peak = (lag: number): number => Math.max(at[lag - 1], at[lag], at[lag + 1])
    strength.push(
      Float32Array.from({ length: lags }, (_, i) => {
        const lag = shortest + i
        // Echte Schläge wiederholen sich auch über mehrere Schläge hinweg und werden oft halbiert.
        // Punktierte Rhythmen tun das nicht und fallen so heraus.
        const multiples = at[lag] + peak(lag * 2) + peak(lag * 3) + peak(lag * 4)
        return (multiples + peak(Math.round(lag / 2))) / 5
      })
    )
  }

  // Menschen empfinden meist ein Tempo um 115 BPM als Grundschlag.
  const preference = Float32Array.from({ length: lags }, (_, i) => {
    const bpm = (60 * FRAMES_PER_SECOND) / (shortest + i)
    return Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.8, 2))
  })
  let best = Float32Array.from(strength[0], (value, i) => value * preference[i])
  const origins: Uint16Array[] = []
  for (let w = 1; w < windows; w++) {
    const next = new Float32Array(lags)
    const origin = new Uint16Array(lags)
    for (let i = 0; i < lags; i++) {
      let top = -Infinity
      for (let j = 0; j < lags; j++) {
        const change = Math.log2((shortest + i) / (shortest + j))
        const value = best[j] - 30 * change * change
        if (value > top) {
          top = value
          origin[i] = j
        }
      }
      next[i] = top + strength[w][i] * preference[i]
    }
    origins.push(origin)
    best = next
  }

  const path = new Array<number>(windows)
  path[windows - 1] = best.indexOf(Math.max(...best))
  for (let w = windows - 1; w > 0; w--) path[w - 1] = origins[w - 1][path[w]]

  const periods = path.map((i, w) => {
    // Zwischen zwei Rasterpunkten genauer schätzen
    const [a, b, c] = [strength[w][i - 1], strength[w][i], strength[w][i + 1]]
    const bend = a - 2 * b + c
    const shift = a === undefined || c === undefined || bend >= 0 ? 0 : (a - c) / (2 * bend)
    return shortest + i + Math.max(-0.5, Math.min(0.5, shift))
  })
  return {
    periodAt: (frame) =>
      periods[Math.max(0, Math.min(windows - 1, Math.round((frame - size / 2) / step)))],
    confidence: mean(path.map((i, w) => strength[w][i]))
  }
}

/** Legt die Schläge so, dass sie Einsätze treffen und gleichmäßig bleiben. */
function placeBeats(onsets: Float32Array, periodAt: (frame: number) => number): number[] {
  const n = onsets.length
  const smooth = onsets.map(
    (value, i) => 0.5 * value + 0.25 * ((onsets[i - 1] ?? 0) + (onsets[i + 1] ?? 0))
  )
  const score = new Float32Array(n)
  const previous = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const period = periodAt(i)
    let top = 0
    for (let j = Math.max(0, Math.round(i - period * 2)); j <= i - period / 2; j++) {
      const stretch = Math.log((i - j) / period)
      const value = score[j] - TIGHTNESS * stretch * stretch
      if (value > top) {
        top = value
        previous[i] = j
      }
    }
    score[i] = smooth[i] + top
  }

  let last = n - 1
  for (let i = Math.max(0, Math.floor(n - periodAt(n - 1))); i < n; i++) {
    if (score[i] > score[last]) last = i
  }
  const beats: number[] = []
  for (let i = last; i >= 0; i = previous[i]) beats.unshift(i)

  // Vor dem ersten und nach dem letzten Ton gibt es nichts zu zählen.
  const audible = (frame: number): boolean =>
    Math.max(...smooth.subarray(Math.max(0, frame - 3), frame + 4)) > 0.3
  const first = beats.findIndex(audible)
  const end = beats.findLastIndex(audible)
  return first < 0 ? [] : beats.slice(first, end + 1)
}

/** Stärkster Einsatz rund um einen Zeitpunkt, denn niemand spielt auf die Millisekunde genau */
const strengthNear = (curve: Float32Array, frame: number): number =>
  Math.max(...curve.subarray(Math.max(0, frame - 3), frame + 4), 0)

/**
 * Bei Offbeats rasten die Schläge manchmal genau dazwischen ein. Über das ganze Lied gesehen
 * verraten Bassdrum und Snare, welche der beiden Lagen die richtige ist.
 */
function fixOffbeat(beats: number[], low: Float32Array, high: Float32Array): number[] {
  const between = beats.slice(1).map((beat, i) => Math.round((beat + beats[i]) / 2))
  const weight = (frames: number[]): number =>
    mean(
      [low, high].map((curve) => {
        const hits = frames.map((frame) => strengthNear(curve, frame))
        return mean(hits) + 2 * mean(hits.map((hit) => (hit > 1 ? 1 : 0)))
      })
    )
  return weight(between) > weight(beats) ? between : beats
}

/** Findet heraus, ob drei oder vier Schläge einen Takt bilden und wo die Eins liegt. */
function findBars(
  beats: number[],
  low: Float32Array,
  high: Float32Array,
  novelty: number[]
): { meter: 3 | 4; firstBar: number } {
  const normalize = (values: number[]): number[] => {
    const average = mean(values)
    const spread = Math.sqrt(mean(values.map((value) => (value - average) ** 2))) || 1
    return values.map((value) => (value - average) / spread)
  }
  const near = (curve: Float32Array): number[] =>
    normalize(beats.map((beat) => strengthNear(curve, beat)))
  const byPhase = (values: number[], meter: number): number[] =>
    Array.from({ length: meter }, (_, phase) => mean(values.filter((_, i) => i % meter === phase)))

  const scores = (meter: number): number[] => {
    const bass = byPhase(near(low), meter)
    const snare = byPhase(near(high), meter)
    const change = byPhase(normalize(novelty), meter)
    // Auf der Eins: Bassdrum und neue Harmonie. Auf den schwachen Schlägen: die Snare.
    return bass.map((_, phase) => {
      const weak = meter === 4 ? [1, 3] : [1, 2]
      const backbeat = mean(weak.map((k) => snare[(phase + k) % meter] - bass[(phase + k) % meter]))
      return bass[phase] + 0.3 * change[phase] + backbeat
    })
  }
  const three = scores(3)
  const four = scores(4)
  // Vierertakte sind viel häufiger, ein Dreier muss deutlich hervortreten.
  const meter = Math.max(...three) > 1 && Math.max(...three) > Math.max(...four) * 1.3 ? 3 : 4
  const best = meter === 3 ? three : four
  return { meter, firstBar: best.indexOf(Math.max(...best)) }
}

/** Klangbild jedes Schlags und wie stark es sich vom vorherigen Umfeld unterscheidet */
function beatNovelty(levels: Float32Array[], beats: number[], reach: number): number[] {
  const ends = [...beats.slice(1), levels.length]
  const sound = beats.map((beat, i) => {
    const average = new Float32Array(BANDS)
    const end = Math.max(beat + 1, ends[i])
    for (let frame = beat; frame < end; frame++) {
      for (let band = 0; band < BANDS; band++) average[band] += levels[frame][band] / (end - beat)
    }
    return average
  })
  return beats.map((_, i) => {
    const before = Math.min(reach, i)
    const after = Math.min(reach, beats.length - i)
    if (!before) return 0
    let distance = 0
    for (let band = 0; band < BANDS; band++) {
      let difference = 0
      for (let k = 1; k <= before; k++) difference -= sound[i - k][band] / before
      for (let k = 0; k < after; k++) difference += sound[i + k][band] / after
      distance += difference * difference
    }
    return Math.sqrt(distance / BANDS)
  })
}

/** Stellen, an denen die Musik deutlich anders wird: Refrain, neues Instrument, Pause */
function findChanges(
  levels: Float32Array[],
  beats: number[],
  meter: number,
  firstBar: number
): number[] {
  const reach = meter * 2
  const novelty = beatNovelty(levels, beats, reach)
  const average = mean(novelty)
  const spread = Math.sqrt(mean(novelty.map((value) => (value - average) ** 2)))
  const threshold = Math.max(0.12, average + spread)
  const changes: number[] = []
  for (let i = meter; i < beats.length - meter; i++) {
    const from = Math.max(0, i - reach)
    if (novelty[i] < threshold || novelty[i] < Math.max(...novelty.slice(from, i + reach + 1))) {
      continue
    }
    // Musik wechselt fast immer auf der Eins, die Messung liegt manchmal einen Schlag daneben.
    const offset = (((i - firstBar) % meter) + meter) % meter
    const beat = offset === 1 ? i - 1 : offset === meter - 1 ? i + 1 : i
    if (changes.at(-1) !== beat) changes.push(beat)
  }
  return changes
}

/** Analysiert ein Lied (mono, ANALYSIS_RATE). Liefert null, wenn kein klarer Takt zu hören ist. */
export function detectRhythm(samples: Float32Array): Rhythm | null {
  if (samples.length < ANALYSIS_RATE * 6) return null
  const levels = bandLevels(samples)
  const onsets = onsetCurve(levels)
  const { periodAt, confidence } = trackTempo(onsets)
  if (!(confidence >= MIN_CONFIDENCE)) return null
  const low = onsetCurve(levels, 0, LOW_BANDS)
  const high = onsetCurve(levels, SNARE_BAND)
  // Bassdrum und Snare liegen auf den Schlägen. Die Mitten lenken nur ab.
  const placed = placeBeats(
    low.map((value, i) => value + high[i]),
    periodAt
  )
  const beats = fixOffbeat(placed, low, high)
  if (beats.length < 8) return null

  const { meter, firstBar } = findBars(beats, low, high, beatNovelty(levels, beats, 1))
  const changes = findChanges(levels, beats, meter, firstBar)

  const gaps = beats.slice(1).map((beat, i) => beat - beats[i])
  // Ein Einsatz fällt auf, sobald er die Mitte des Messfensters erreicht.
  const toSeconds = (beat: number): number =>
    Math.round(((beat * HOP + WINDOW / 2) / ANALYSIS_RATE) * 1000) / 1000
  return {
    bpm: Math.round((600 * FRAMES_PER_SECOND) / mean(gaps)) / 10,
    beats: beats.map(toSeconds),
    meter,
    firstBar,
    changes: changes.map((i) => toSeconds(beats[i]))
  }
}
