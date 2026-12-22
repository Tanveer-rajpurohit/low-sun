import { test as base, expect, type Page } from '@playwright/test'
import type { Game, Mode } from '../../src/game'

declare global {
  interface Window {
    lowSun: Game
  }
}

/** Every test also fails on any console error or uncaught exception. */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = []
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      page.on('pageerror', (e) => errors.push(String(e)))
      await use(errors)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

/** Rules do not depend on picture quality, so these tests draw on Low. start and camera specs keep the real setting. */
export async function drawLight(page: Page) {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('low-sun'))
        localStorage.setItem('low-sun', JSON.stringify({ settings: { quality: 'Low' } }))
    } catch {}
  })
}
export async function openMenu(page: Page, map = 'ember') {
  await page.goto(`/?test&map=${map}`)
  await expect(page.locator('#menu')).toBeVisible({ timeout: 40000 })
  await page.waitForFunction(() => window.lowSun?.phase === 'menu', null, { timeout: 40000 })
}
export async function fly(page: Page, mode: Mode, map = 'ember') {
  await openMenu(page, map)
  await page.locator(`[data-mode=${mode}]`).click()
  await page.waitForFunction(() => window.lowSun.phase === 'flying')
}
export const phase = (page: Page) => page.evaluate(() => window.lowSun.phase)
