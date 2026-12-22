import { expect, fly, test } from './help'

test('C switches to a cockpit with a live HUD and radar, and back', async ({ page }) => {
  await fly(page, 'free')
  await page.evaluate(() => {
    window.lowSun.autopilot = true
  })
  const amber = () =>
    page.evaluate(() => {
      // Draws its own frames: a busy machine may not have got round to any.
      for (let i = 0; i < 5; i++) window.lowSun.frame(1 / 60)
      const c = document.querySelector<HTMLCanvasElement>('#hud')!
      const d = c
        .getContext('2d')!
        .getImageData(0, Math.floor(c.height * 0.7), c.width, Math.floor(c.height * 0.3)).data
      let n = 0
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3] === 255 && d[i] > 80 && d[i] > d[i + 1] * 1.3 && d[i + 1] > d[i + 2] * 1.6) n++
      return n
    })
  expect(await amber()).toBeLessThan(200)
  await page.keyboard.press('c')
  await expect.poll(amber).toBeGreaterThan(1000)
  await page.keyboard.press('c')
  await expect.poll(amber).toBeLessThan(200)
})

test('keyboard and mouse both steer', async ({ page }) => {
  await fly(page, 'free')
  const heading = () =>
    page.evaluate(() => {
      const q = window.lowSun.flight.quat
      return Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.x * q.x + q.y * q.y))
    })
  const turn = async (act: () => Promise<void>) => {
    const a = await heading()
    await act()
    await page.waitForTimeout(600)
    const b = await heading()
    return Math.atan2(Math.sin(b - a), Math.cos(b - a))
  }
  // Up in open air first, so nothing gets in the way.
  await page.evaluate(() => {
    window.lowSun.flight.pos.y = 900
  })
  expect(await turn(() => page.keyboard.down('d'))).toBeLessThan(-0.05)
  await page.keyboard.up('d')
  await page.waitForTimeout(500)
  expect(
    await turn(async () => {
      // Real mouse travel, whether or not the browser granted pointer lock.
      await page.mouse.move(640, 360)
      await page.mouse.move(340, 360, { steps: 6 })
    }),
  ).toBeGreaterThan(0.05)
})
