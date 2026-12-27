/** Was für die Planung eines Bildwechsels über ein Diashow-Fenster bekannt sein muss */
export interface Place {
  /** Eintrag, der gerade zu sehen ist */
  index: number
  /** false, wenn das Fenster diesen Wechsel auslässt, etwa weil sein Video noch läuft */
  moves: boolean
  /** Ob das Fenster schon einmal am Ende der Diashow angekommen ist */
  done: boolean
}

export interface Rotation {
  length: number
  repeat: boolean
  isBroken(index: number): boolean
}

/** Der nächste passende Eintrag in dieser Richtung. Mit `wrap` geht es am Ende von vorn weiter. */
export function findEntry(
  { length, isBroken }: Rotation,
  from: number,
  direction: 1 | -1,
  wrap: boolean,
  avoid?: ReadonlySet<number>
): number | null {
  for (let step = 1; step <= length; step++) {
    let candidate = from + direction * step
    if (wrap) candidate = ((candidate % length) + length) % length
    else if (candidate < 0 || candidate >= length) return null
    if (!isBroken(candidate) && !avoid?.has(candidate)) return candidate
  }
  return null
}

/**
 * Plant einen gemeinsamen Wechsel so, dass alle Fenster möglichst verschiedene Bilder zeigen.
 *
 * Ohne Wiederholung endet die Diashow, sobald jedes Fenster einmal am Ende war. Wer früher dort
 * ankommt, macht bis dahin von vorn weiter.
 *
 * @returns null, wenn die Diashow zu Ende ist
 */
export function planStep(rotation: Rotation, places: Place[], direction: 1 | -1): Place[] | null {
  const { repeat } = rotation
  const taken = new Set(places.filter((place) => !place.moves).map((place) => place.index))
  const next: Place[] = []
  for (const place of places) {
    if (!place.moves) {
      next.push(place)
      continue
    }
    const ahead = findEntry(rotation, place.index, direction, repeat, taken)
    const done = place.done || (direction === 1 && !repeat && ahead === null)
    let index = ahead
    if (index === null && direction === -1 && !repeat && places.length === 1) {
      // Vor dem ersten Bild gibt es nichts: Es beginnt einfach neu.
      const usable = place.index >= 0 && !rotation.isBroken(place.index)
      index = usable ? place.index : findEntry(rotation, place.index, 1, false)
    }
    index ??=
      findEntry(rotation, place.index, direction, true, taken) ??
      findEntry(rotation, place.index, direction, true)
    if (index === null) return null
    taken.add(index)
    next.push({ ...place, index, done })
  }
  return direction === 1 && !repeat && next.every((place) => place.done) ? null : next
}
