import { expect, test } from './help'

const PLACES = [
  ['ember', 'Ember Isles'],
  ['saltglass', 'Saltglass'],
  ['fjord', 'Hollow Fjord'],
  ['cinder', 'Cinder Coast'],
] as const

for (const [id, name] of PLACES) {
  test(`pick ${name} from the menu and fly it`, async ({ page }) => {
    // Start somewhere else so choosing is really tested.
    await page.goto(`/?test&map=${id === 'ember' ? 'cinder' : 'ember'}`)
    await expect(page.locator('#menu')).toBeVisible({ timeout: 40000 })
    await page.getByRole('radio', { name }).click()
    await expect(page.locator('h1')).toHaveText(name)
    await page.waitForFunction(
      (want) => window.lowSun.phase === 'menu' && window.lowSun.map === want,
      id,
      { timeout: 40000 },
    )
    await page.getByRole('button', { name: /Free flight/ }).click()
    await page.waitForFunction(() => window.lowSun.phase === 'flying')
    const moved = await page.evaluate(async () => {
      const from = window.lowSun.flight.pos.clone()
      window.lowSun.autopilot = true
      await new Promise((r) => setTimeout(r, 1500))
      return window.lowSun.flight.pos.distanceTo(from)
    })
    expect(moved).toBeGreaterThan(40)
    // The picture is a picture: many colours, not one flat clear.
    const colours = await page.evaluate(() => {
      const g = window.lowSun
      g.frame(0.016)
      const c = document.createElement('canvas')
      c.width = 64
      c.height = 64
      const x = c.getContext('2d')!
      x.drawImage(g.pipe.canvas, 0, 0, 64, 64)
      const d = x.getImageData(0, 0, 64, 64).data
      const seen = new Set<number>()
      for (let i = 0; i < d.length; i += 4)
        seen.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4))
      return seen.size
    })
    expect(colours).toBeGreaterThan(40)
  })
}
