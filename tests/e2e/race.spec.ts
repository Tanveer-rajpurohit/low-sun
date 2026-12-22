import { drawLight, expect, fly, openMenu, test } from './help'

test.beforeEach(({ page }) => drawLight(page))

test('finish a race, keep the time, then race the ghost', async ({ page }) => {
  await fly(page, 'race')
  await page.evaluate(() => {
    window.lowSun.autopilot = true
    window.lowSun.advance(150)
  })
  await expect(page.locator('#results')).toBeVisible()
  await expect(page.locator('#result-title')).toHaveText('New best')
  const time = (await page.locator('#result-figure').textContent())!
  expect(time).toMatch(/^\d:\d\d\.\d\d$/)
  await openMenu(page)
  await expect(page.locator('[data-mode=race]')).toContainText(`Best ${time}`)
  await page.locator('[data-mode=race]').click()
  await page.waitForFunction(() => window.lowSun.phase === 'flying')
  const shown = await page.evaluate(() => {
    const g = window.lowSun
    g.autopilot = true
    g.advance(14)
    // Drop back so the ghost pulls ahead into view.
    g.race!.flown += 1.5
    g.frame(0.016)
    return (g as unknown as { ghost: { group: { visible: boolean } } }).ghost.group.visible
  })
  expect(shown).toBe(true)
})
