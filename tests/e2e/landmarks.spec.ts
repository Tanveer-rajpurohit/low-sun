import { drawLight, expect, fly, openMenu, test } from './help'

test.beforeEach(({ page }) => drawLight(page))

test('a landmark is found by flying near it and stays found', async ({ page }) => {
  await fly(page, 'free')
  const name = await page.evaluate(() => {
    const g = window.lowSun
    const l = g.stage.world.landmarks[0]
    g.flight.pos.copy(l.pos)
    g.flight.pos.y += 260
    g.advance(0.1)
    return g.save.found.ember?.[0] === l.name && l.name
  })
  expect(name).toBeTruthy()
  await openMenu(page)
  await expect(page.locator('[data-mode=free]')).toContainText('1 of 5 found')
})
