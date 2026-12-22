import { describe, expect, it } from 'vitest'
import { Pace } from '../../src/core/pace'

const run = (pace: Pace, frames: number[]) => frames.some((dt) => pace.tooSlow(dt))
const steady = (dt: number, seconds: number) => Array(Math.ceil(seconds / dt)).fill(dt) as number[]

describe('automatic quality', () => {
  it('leaves a fast machine alone', () => {
    expect(run(new Pace(), steady(1 / 60, 30))).toBe(false)
  })
  it('forgives single hitches, however long', () => {
    const frames = steady(1 / 144, 20)
    for (let i = 200; i < frames.length; i += 200) frames[i] = 0.35
    expect(run(new Pace(), frames)).toBe(false)
  })
  it('steps down within five seconds when most frames are slow', () => {
    expect(run(new Pace(), steady(1 / 25, 5))).toBe(true)
  })
  it('gives the new setting time to prove itself', () => {
    const pace = new Pace()
    run(pace, steady(1 / 25, 5))
    pace.reset()
    expect(run(pace, steady(1 / 25, 2))).toBe(false)
  })
})
