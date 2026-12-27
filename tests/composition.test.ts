import { describe, expect, it } from 'vitest'
import type { Layer } from '../src/shared/types'
import {
  boxCorner,
  contains,
  cropLayer,
  dragCorner,
  dragCrop,
  fitLayer,
  layerBox,
  moveLayer,
  newLayer,
  normalizeAngle,
  outerSize,
  reframe,
  snapAngle,
  WHOLE
} from '../src/renderer/src/player/composition'

const canvas = { width: 1800, height: 1130 }
const aspect = canvas.width / canvas.height
const landscape = { width: 6000, height: 4000 }
const portrait = { width: 3000, height: 4000 }
const at = (change: Partial<Layer> = {}, picture = landscape): Layer => ({
  ...newLayer('a', picture, aspect),
  ...change
})

describe('fitLayer', () => {
  it('zeigt ein neues Foto ganz und mittig', () => {
    const box = layerBox(at({}, portrait), portrait, canvas)
    expect(box).toMatchObject({ x: 900, y: 565 })
    expect(box.height).toBeCloseTo(1130)
    expect(box.width).toBeCloseTo(847.5)
  })

  it.each([0, 17, 90, -90, 180])('bringt auf Höhe oder Breite bei %i Grad', (angle) => {
    const crop = { x: 0.1, y: 0.2, width: 0.5, height: 0.6 }
    for (const picture of [landscape, portrait]) {
      const layer = at({ angle, crop, x: 0.3, y: 0.2 })
      const shape = layerBox(layer, picture, canvas)
      const tall = layerBox(fitLayer(layer, picture, aspect, 'height'), picture, canvas)
      expect(outerSize(tall, angle).height).toBeCloseTo(1130)
      expect(tall.x).toBeCloseTo(540)
      expect(tall.y).toBeCloseTo(565)
      const wide = layerBox(fitLayer(layer, picture, aspect, 'width'), picture, canvas)
      expect(outerSize(wide, angle).width).toBeCloseTo(1800)
      expect(wide.x).toBeCloseTo(900)
      expect(wide.y).toBeCloseTo(226)
      for (const box of [tall, wide]) {
        expect(box.width / box.height).toBeCloseTo(shape.width / shape.height)
      }
    }
  })

  it.each([0, 30, 90, -45])('passt das ganze Foto ein bei %i Grad', (angle) => {
    const box = layerBox(fitLayer(at({ angle }), landscape, aspect, 'contain'), landscape, canvas)
    const outer = outerSize(box, angle)
    expect(outer.width).toBeLessThanOrEqual(1800.001)
    expect(outer.height).toBeLessThanOrEqual(1130.001)
    expect(Math.max(outer.width / 1800, outer.height / 1130)).toBeCloseTo(1)
  })
})

describe('Zuschneiden', () => {
  it.each([0, 90, 37])('lässt das Foto auf der Leinwand stehen bei %i Grad', (angle) => {
    const layer = at({ angle, x: 0.4, y: 0.7, width: 0.5 })
    const crop = { x: 0.25, y: 0.1, width: 0.5, height: 0.6 }
    const cropped = cropLayer(layer, crop, landscape, canvas)
    // Die linke obere Ecke des Ausschnitts liegt dort, wo sie im ganzen Foto lag.
    const whole = layerBox(layer, landscape, canvas)
    const expected = boxCorner(whole, { x: 2 * crop.x - 1, y: 2 * crop.y - 1 })
    const corner = boxCorner(layerBox(cropped, landscape, canvas), { x: -1, y: -1 })
    expect(corner.x).toBeCloseTo(expected.x)
    expect(corner.y).toBeCloseTo(expected.y)
    const back = cropLayer(cropped, WHOLE, landscape, canvas)
    expect(back.x).toBeCloseTo(layer.x)
    expect(back.y).toBeCloseTo(layer.y)
    expect(back.width).toBeCloseTo(layer.width)
  })

  it('bleibt im Foto und wird nicht leer', () => {
    expect(dragCrop(WHOLE, { x: -1, y: 0 }, { x: 0.25, y: 0.9 })).toEqual({
      x: 0.25,
      y: 0,
      width: 0.75,
      height: 1
    })
    expect(dragCrop(WHOLE, { x: 1, y: 1 }, { x: -5, y: 5 })).toEqual({ ...WHOLE, width: 0.03 })
    const small = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 }
    expect(dragCrop(small, { x: 0, y: 0 }, { x: 9, y: -9 })).toEqual({ ...small, x: 0.5, y: 0 })
  })
})

describe('Ziehen', () => {
  it('hält beim Vergrößern die gegenüberliegende Ecke fest', () => {
    const layer = at({ angle: 25, x: 0.5, y: 0.5, width: 0.3 })
    const box = layerBox(layer, landscape, canvas)
    const fixed = boxCorner(box, { x: -1, y: -1 })
    const moving = boxCorner(box, { x: 1, y: 1 })
    const pointer = {
      x: fixed.x + (moving.x - fixed.x) * 1.5,
      y: fixed.y + (moving.y - fixed.y) * 1.5
    }
    const { layer: bigger } = dragCorner(layer, landscape, canvas, { x: 1, y: 1 }, pointer, 8)
    const next = boxCorner(layerBox(bigger, landscape, canvas), { x: -1, y: -1 })
    expect(bigger.width).toBeCloseTo(0.45)
    expect(next.x).toBeCloseTo(fixed.x)
    expect(next.y).toBeCloseTo(fixed.y)
  })

  it('rastet beim Vergrößern am Rand der Leinwand ein', () => {
    const layer = at({ x: 0.25, y: 0.3, width: 0.5 })
    const box = layerBox(layer, landscape, canvas)
    const pointer = { x: 1795, y: box.y - box.height / 2 + (1795 * box.height) / box.width }
    const result = dragCorner(layer, landscape, canvas, { x: 1, y: 1 }, pointer, 8)
    const bigger = layerBox(result.layer, landscape, canvas)
    expect(bigger.x + bigger.width / 2).toBeCloseTo(1800)
    expect(result.guides).toEqual({ x: 1800, y: null })
  })

  it('rastet mit der gezogenen Ecke an der Mitte der Leinwand ein', () => {
    const layer = at({ x: 0.2, y: 0.8, width: 0.2 })
    const box = layerBox(layer, landscape, canvas)
    const left = box.x - box.width / 2
    const pointer = {
      x: 895,
      y: box.y - box.height / 2 + ((895 - left) * box.height) / box.width
    }
    const result = dragCorner(layer, landscape, canvas, { x: 1, y: 1 }, pointer, 8)
    const bigger = layerBox(result.layer, landscape, canvas)
    expect(bigger.x + bigger.width / 2).toBeCloseTo(900)
    expect(bigger.x - bigger.width / 2).toBeCloseTo(left)
    expect(result.guides).toEqual({ x: 900, y: null })
  })

  it.each([0, 90, 30])('rastet mit dem Rand an der Mitte der Leinwand ein bei %i Grad', (angle) => {
    const layer = at({ x: 0.5, y: 0.5, width: 0.2, angle })
    const outer = outerSize(layerBox(layer, landscape, canvas), angle)
    const by = { x: outer.width / 2 + 5, y: -outer.height / 2 - 5 }
    const { layer: moved, guides } = moveLayer(layer, landscape, canvas, by, 8)
    const box = layerBox(moved, landscape, canvas)
    expect(box.x - outer.width / 2).toBeCloseTo(900)
    expect(box.y + outer.height / 2).toBeCloseTo(565)
    expect(guides).toEqual({ x: 900, y: 565 })
  })

  it('rastet beim Verschieben an Rand und Mitte ein, sonst nicht', () => {
    const layer = at({ x: 0.5, y: 0.5, width: 0.2 })
    const { layer: moved, guides } = moveLayer(layer, landscape, canvas, { x: -715, y: 5 }, 8)
    const box = layerBox(moved, landscape, canvas)
    expect(box.x - box.width / 2).toBeCloseTo(0)
    expect(moved.y).toBeCloseTo(0.5)
    expect(guides).toEqual({ x: 0, y: 565 })
    const free = moveLayer(layer, landscape, canvas, { x: 100, y: 100 }, 8)
    expect(free.guides).toEqual({ x: null, y: null })
    expect(free.layer.x).toBeCloseTo(0.5 + 100 / 1800)
  })
})

describe('Einrasten an anderen Bildern', () => {
  // Ränder bei 300 und 700 waagerecht, 200 und 500 senkrecht
  const other = { x: 500, y: 350, width: 400, height: 300, angle: 0 }
  // 360 breit, 240 hoch, Mitte bei 900 und 565
  const layer = at({ width: 0.2 })
  const move = (x: number, y: number, others = [other]): ReturnType<typeof moveLayer> =>
    moveLayer(layer, landscape, canvas, { x: x - 900, y: y - 565 }, 8, others)

  it('legt sich beim Verschieben Rand an Rand', () => {
    const { layer: moved, guides } = move(700 + 180 + 6, 400)
    expect(moved.x * 1800).toBeCloseTo(880)
    expect(guides).toEqual({ x: 700, y: null })
  })

  it('richtet sich dabei auch an der Oberkante aus', () => {
    const { layer: moved, guides } = move(700 + 180 - 5, 200 + 120 + 4)
    expect(moved.x * 1800).toBeCloseTo(880)
    expect(moved.y * 1130).toBeCloseTo(320)
    expect(guides).toEqual({ x: 700, y: 200 })
  })

  it('beachtet nur gerade Bilder, die berührt werden, und keine Ränder außerhalb', () => {
    expect(move(886, 800).guides).toEqual({ x: null, y: null })
    expect(move(886, 400, [{ ...other, angle: 20 }]).guides).toEqual({ x: null, y: null })
    expect(move(-100 - 180, 400, [{ ...other, x: 100 }]).guides.x).toBeNull()
  })

  it('rastet auch beim Vergrößern ein', () => {
    const small = at({ x: 0.5, y: 0.35, width: 0.1 })
    const box = layerBox(small, landscape, canvas)
    const right = box.x + box.width / 2
    const pointer = { x: 706, y: box.y - box.height / 2 - ((right - 706 - box.width) * 2) / 3 }
    const result = dragCorner(small, landscape, canvas, { x: -1, y: -1 }, pointer, 8, [other])
    const bigger = layerBox(result.layer, landscape, canvas)
    expect(bigger.x - bigger.width / 2).toBeCloseTo(700)
    expect(bigger.x + bigger.width / 2).toBeCloseTo(right)
    expect(result.guides).toEqual({ x: 700, y: null })
  })
})

describe('contains', () => {
  it('berücksichtigt die Drehung', () => {
    const box = { x: 100, y: 100, width: 80, height: 20, angle: 90 }
    expect(contains(box, { x: 100, y: 135 })).toBe(true)
    expect(contains(box, { x: 135, y: 100 })).toBe(false)
  })
})

describe('Winkel', () => {
  it('rastet nahe rechten Winkeln ein', () => {
    expect([3, 88, -92, 179, 45, 200].map(snapAngle)).toEqual([0, 90, -90, 180, 45, -160])
    expect(normalizeAngle(-180)).toBe(180)
  })
})

describe('reframe', () => {
  it('passt eine Anordnung mittig in ein anderes Format ein', () => {
    const full = fitLayer(at(), landscape, aspect, 'width')
    const [wide] = reframe([full], aspect, 16 / 9)
    const box = layerBox(wide, landscape, { width: 1920, height: 1080 })
    const before = layerBox(full, landscape, canvas)
    // Gleich viel vom Foto, nur im Maßstab der neuen Höhe
    expect(box.height / 1080).toBeCloseTo(before.height / 1130)
    expect(box.width / box.height).toBeCloseTo(1.5)
    expect(reframe([full], aspect, aspect)[0]).toBe(full)
  })
})
