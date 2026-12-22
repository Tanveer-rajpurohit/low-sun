/** Drawing on the picture's own pixel grid: no smoothing, one unit is one chunky pixel. */

const GLYPHS: Record<string, string> = {
  A: 'ehhvhhh',
  B: 'uhhuhhu',
  C: 'ehggghe',
  D: 'uhhhhhu',
  E: 'vgguggv',
  F: 'vgguggg',
  G: 'ehgnhhe',
  H: 'hhhvhhh',
  I: 'e44444e',
  J: '72222ic',
  K: 'hikokih',
  L: 'ggggggv',
  M: 'hrllhhh',
  N: 'hpljhhh',
  O: 'ehhhhhe',
  P: 'uhhuggg',
  Q: 'ehhhlid',
  R: 'uhhukih',
  S: 'fgge11u',
  T: 'v444444',
  U: 'hhhhhhe',
  V: 'hhhhha4',
  W: 'hhhllla',
  X: 'hha4ahh',
  Y: 'hha4444',
  Z: 'v1248gv',
  0: 'ehjlphe',
  1: '4c4444e',
  2: 'eh1248v',
  3: 'v2421he',
  4: '26aiv22',
  5: 'vgu11he',
  6: '68guhhe',
  7: 'v124888',
  8: 'ehhehhe',
  9: 'ehhf12c',
  '.': '00000cc',
  ',': '0000c48',
  ':': '0cc0cc0',
  '/': '01248g0',
  '-': '000v000',
  '+': '044v440',
  '%': 'op248j3',
  "'": '4480000',
  '!': '4444404',
  '?': 'eh12404',
}

export class Pixels {
  readonly g: CanvasRenderingContext2D
  constructor(g: CanvasRenderingContext2D) {
    this.g = g
  }
  colour(c: string) {
    this.g.fillStyle = c
    return this
  }
  rect(x: number, y: number, w: number, h: number) {
    this.g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h))
  }
  frame(x: number, y: number, w: number, h: number) {
    this.rect(x, y, w, 1)
    this.rect(x, y + h - 1, w, 1)
    this.rect(x, y, 1, h)
    this.rect(x + w - 1, y, 1, h)
  }
  line(x0: number, y0: number, x1: number, y1: number, dash = 0) {
    x0 = Math.round(x0)
    y0 = Math.round(y0)
    x1 = Math.round(x1)
    y1 = Math.round(y1)
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))
    if (n > 4000) return
    for (let i = 0; i <= n; i++) {
      if (dash && Math.floor(i / dash) % 2) continue
      const t = n ? i / n : 0
      this.g.fillRect(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), 1, 1)
    }
  }
  circle(x: number, y: number, r: number, from = 0, to = Math.PI * 2, every = 1) {
    const n = Math.ceil((to - from) * r * 1.1)
    for (let i = 0; i <= n; i += every) {
      const a = from + ((to - from) * i) / n
      this.g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1)
    }
  }
  disc(x: number, y: number, r: number) {
    for (let j = -Math.floor(r); j <= r; j++) {
      const w = Math.floor(Math.sqrt(r * r - j * j))
      this.g.fillRect(Math.round(x) - w, Math.round(y) + j, w * 2 + 1, 1)
    }
  }
  /** align: 0 left, 0.5 centre, 1 right */
  text(s: string, x: number, y: number, align = 0, size = 1) {
    let cx = Math.round(x - width(s, size) * align)
    const top = Math.round(y)
    for (const ch of s.toUpperCase()) {
      const rows = GLYPHS[ch]
      if (rows) {
        for (let r = 0; r < 7; r++) {
          const bits = Number.parseInt(rows[r], 32)
          for (let b = 0; b < 5; b++) {
            if (bits & (16 >> b)) this.g.fillRect(cx + b * size, top + r * size, size, size)
          }
        }
      }
      cx += 6 * size
    }
  }
  /** Text with a dark edge, readable over any part of the painting. */
  label(s: string, x: number, y: number, colour: string, ink: string, align = 0, size = 1) {
    this.colour(ink)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
    ])
      this.text(s, x + dx, y + dy, align, size)
    this.colour(colour)
    this.text(s, x, y, align, size)
  }
}
export const width = (s: string, size = 1) => Math.max(0, s.length * 6 - 1) * size
