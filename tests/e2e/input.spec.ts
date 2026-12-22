import { drawLight, expect, fly, openMenu, phase, test } from './help'

test.beforeEach(({ page }) => drawLight(page))

/** Runs real frames in one go, so nothing else moves the clock in between. */
const HEADING = `(q) => Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y))`

test('a held key gives the same turn at 30 and 144 frames a second', async ({ page }) => {
  await fly(page, 'free')
  const [slow, fast] = await page.evaluate((heading) => {
    const of = new Function(`return ${heading}`)() as (q: unknown) => number
    const g = window.lowSun
    const start = g.flight.pos.clone().setY(900)
    const quat = g.flight.quat.clone()
    return [30, 144].map((fps) => {
      g.input.release()
      g.flight = { ...g.flight, pos: start.clone(), quat: quat.clone(), stickX: 0, stickY: 0 }
      g.input.press('right', true)
      for (let i = 0; i < fps * 2; i++) g.frame(1 / fps)
      g.input.press('right', false)
      return { turn: of(g.flight.quat), pos: g.flight.pos.toArray() }
    })
  }, HEADING)
  expect(Math.abs(slow.turn - fast.turn)).toBeLessThan(0.06)
  expect(Math.hypot(...slow.pos.map((v, i) => v - fast.pos[i]))).toBeLessThan(16)
})

test('every roll press counts on a very fast screen', async ({ page }) => {
  await fly(page, 'free')
  const rolls = await page.evaluate(() => {
    const g = window.lowSun
    let n = 0
    for (let k = 0; k < 12; k++) {
      g.flight.pos.y = 900
      for (let i = 0; i < 480; i++) g.frame(1 / 240)
      // Shift the press by one frame each time, to land on frames with no step too.
      for (let i = 0; i < k; i++) g.frame(1 / 240)
      dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }))
      for (let i = 0; i < 6; i++) g.frame(1 / 240)
      if (g.flight.rollTime > 0) n++
    }
    return n
  })
  expect(rolls).toBe(12)
})

test('a gamepad flies, pauses, resumes and works the menus', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = {
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
    }
    navigator.getGamepads = () => [pad as unknown as Gamepad, null, null, null]
    Object.assign(window, { pad })
  })
  type Pad = { axes: number[]; buttons: { pressed: boolean }[] }
  const tap = async (button: number) => {
    await page.evaluate((b) => {
      ;(window as unknown as { pad: Pad }).pad.buttons[b].pressed = true
    }, button)
    await page.waitForTimeout(150)
    await page.evaluate((b) => {
      ;(window as unknown as { pad: Pad }).pad.buttons[b].pressed = false
    }, button)
    await page.waitForTimeout(150)
  }
  await openMenu(page)
  await page.waitForTimeout(700)
  await page.locator('[data-mode=free]').focus()
  await tap(0)
  await expect.poll(() => phase(page)).toBe('flying')

  // Pulling back dives as the mouse does; ticking "Pull back to climb" reverses it.
  const climb = (invert: boolean) =>
    page.evaluate((flip) => {
      const g = window.lowSun
      g.save.settings.invert = flip
      g.flight.pos.y = 900
      ;(window as unknown as { pad: Pad }).pad.axes[1] = 1
      for (let i = 0; i < 10; i++) g.frame(1 / 60)
      ;(window as unknown as { pad: Pad }).pad.axes[1] = 0
      return g.input.controls.steerY
    }, invert)
  expect(await climb(false)).toBeLessThan(-0.8)
  expect(await climb(true)).toBeGreaterThan(0.8)

  await tap(9)
  expect(await phase(page)).toBe('paused')
  await tap(9)
  expect(await phase(page)).toBe('flying')
})

test('touch steers, and going back to the mouse works', async ({ page }) => {
  await fly(page, 'free')
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: 300 }],
    })
  await touch('touchStart', 400)
  await touch('touchMove', 460)
  await expect(page.locator('#touch')).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => window.lowSun.input.controls.steerX))
    .toBeGreaterThan(0.6)
  await touch('touchEnd')
  await page.mouse.move(300, 200)
  await page.mouse.move(320, 220)
  await expect(page.locator('#touch')).toBeHidden()
})
