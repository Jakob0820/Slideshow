import { describe, expect, it } from 'vitest'
import { cleanPhoto, cleanTrim } from '../src/main/edits'

const crop = { x: 0, y: 0, width: 1, height: 1 }
const layer = (source: string): object => ({ source, crop, x: 0.5, y: 0.5, width: 1, angle: 0 })

describe('cleanPhoto', () => {
  it('behält gültige Ebenen in ihrer Reihenfolge', () => {
    const photo = { aspect: 1.6, layers: [layer('b'), layer('a')] } as never
    expect(cleanPhoto(photo, 'a', ['b'])).toEqual(photo)
  })

  it('wirft fremde, doppelte und unsinnige Ebenen hinaus', () => {
    const broken = { ...layer('b'), width: Number.NaN }
    const outside = { ...layer('c'), crop: { x: 0.5, y: 0, width: 0.8, height: 1 } }
    const photo = {
      aspect: 1.6,
      layers: [layer('a'), layer('a'), layer('x'), broken, outside, null]
    }
    expect(cleanPhoto(photo as never, 'a', ['b', 'c'])?.layers).toEqual([layer('a')])
  })

  it('verwirft die Bearbeitung, wenn das eigene Foto fehlt', () => {
    expect(cleanPhoto({ aspect: 1.6, layers: [layer('b')] } as never, 'a', ['b'])).toBeUndefined()
    expect(cleanPhoto({ aspect: 0, layers: [layer('a')] } as never, 'a', [])).toBeUndefined()
  })
})

describe('cleanTrim', () => {
  it('nimmt nur sinnvolle Bereiche an', () => {
    expect(cleanTrim({ start: 1, end: 4.2 })).toEqual({ start: 1, end: 4.2 })
    expect(cleanTrim({ start: 1, end: 1.2 })).toBeUndefined()
    expect(cleanTrim({ start: -1, end: 4 })).toBeUndefined()
    expect(cleanTrim(null)).toBeUndefined()
  })
})
