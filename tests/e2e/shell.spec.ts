import type { Page } from '@playwright/test'
import { drawLight, expect, fly, openMenu, phase, test } from './help'

test.beforeEach(({ page }) => drawLight(page))

const rushWhileBoosting = (page: Page) =>
  page.evaluate(() => {
    const g = window.lowSun
    g.flight.pos.y = 900
    g.input.press('boost', true)
    for (let i = 0; i < 40; i++) g.frame(1 / 60)
    return { boosting: g.flight.boosting, rush: g.pipe.post.uRush.value }
  })

test('menu fits the screen', async ({ page }) => {
  await openMenu(page)
  const over = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#menu button, #menu h1, #menu p')]
      .filter((e) => {
        const r = e.getBoundingClientRect()
        return (
          r.width > 0 &&
          (r.left < 0 ||
            r.top < 0 ||
            r.right > innerWidth + 1 ||
            r.bottom > innerHeight + 1 ||
            e.scrollWidth > e.clientWidth + 6)
        )
      })
      .map((e) => e.textContent),
  )
  expect(over).toEqual([])
})

test('pause, resume and leave', async ({ page }) => {
  await fly(page, 'free')
  await page.keyboard.press('p')
  await expect(page.locator('#paused')).toBeVisible()
  const still = await page.evaluate(async () => {
    const z = window.lowSun.flight.pos.z
    await new Promise((r) => setTimeout(r, 300))
    return z === window.lowSun.flight.pos.z
  })
  expect(still).toBe(true)
  await page.locator('#resume').click()
  expect(await phase(page)).toBe('flying')
  await page.keyboard.press('p')
  await page.locator('#leave').click()
  await expect(page.locator('#menu')).toBeVisible()
})

test('settings and sound are remembered', async ({ page }) => {
  await openMenu(page)
  await page.locator('#open-settings').click()
  await page.getByLabel('Pull back to climb').check()
  await page.getByLabel('Low', { exact: true }).check()
  await page.getByLabel('Volume').fill('0.3')
  await page.getByRole('button', { name: 'Done' }).click()
  await expect.poll(() => page.evaluate(() => window.lowSun.audio.running)).toBe(true)
  await page.keyboard.press('m')
  await openMenu(page)
  expect(await page.evaluate(() => window.lowSun.save.settings)).toMatchObject({
    invert: true,
    quality: 'Low',
    volume: 0.3,
    muted: true,
  })
})

test('crashing puts you back in clear air', async ({ page }) => {
  await fly(page, 'free')
  const after = await page.evaluate(() => {
    const g = window.lowSun
    g.flight.pos.y = -20
    g.advance(0.05)
    const crashed = g.phase
    g.advance(2)
    const alive = g.phase
    return { crashed, alive, y: g.flight.pos.y }
  })
  expect(after.crashed).toBe('crashed')
  expect(after.alive).toBe('flying')
  expect(after.y).toBeGreaterThan(50)
})

test('plays with blocked storage and reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error('blocked')
    }
    Storage.prototype.setItem = () => {
      throw new Error('blocked')
    }
  })
  await fly(page, 'free')
  expect(await rushWhileBoosting(page)).toEqual({ boosting: true, rush: 0 })
})

test('boost smears the picture when motion is welcome', async ({ page }) => {
  await fly(page, 'free')
  const seen = await rushWhileBoosting(page)
  expect(seen.boosting).toBe(true)
  expect(seen.rush).toBeGreaterThan(0.5)
})

test('Escape closes settings without unpausing', async ({ page }) => {
  await fly(page, 'free')
  await page.keyboard.press('p')
  await page.locator('#paused-settings').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('#settings')).toBeHidden()
  expect(await phase(page)).toBe('paused')
})

test('losing focus during a crash pauses once back in the air', async ({ page }) => {
  await fly(page, 'free')
  expect(
    await page.evaluate(() => {
      const g = window.lowSun
      g.flight.pos.y = -20
      g.advance(0.05)
      dispatchEvent(new Event('blur'))
      const during = g.phase
      g.advance(2)
      return [during, g.phase]
    }),
  ).toEqual(['crashed', 'paused'])
})

test('losing the graphics card mid-flight frees the mouse and stops the game', async ({
  page,
  errors,
}) => {
  await fly(page, 'free')
  await page.evaluate(() => window.lowSun.pipe.renderer.forceContextLoss())
  await expect(page.getByRole('alert')).toContainText('The picture was lost')
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true)
  await page.keyboard.press('p')
  await expect(page.locator('#paused')).toBeHidden()
  await page.locator('#reload').click()
  await expect(page.locator('#menu')).toBeVisible({ timeout: 40000 })
  errors.length = 0
})

test('explains itself without WebGL2', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      return type === 'webgl2' ? null : Reflect.apply(real, this, [type, ...rest])
    } as typeof real
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('No 3D here')
})

test('offers a reload when the graphics card drops out', async ({ page, errors }) => {
  await openMenu(page)
  await page.evaluate(() => window.lowSun.pipe.renderer.forceContextLoss())
  await expect(page.getByRole('alert')).toContainText('The picture was lost')
  errors.length = 0
})

test('touch buttons never cover the speed and height', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only')
  await openMenu(page)
  await page.locator('[data-mode=sortie]').tap()
  await page.waitForFunction(() => window.lowSun.phase === 'flying')
  await expect(page.locator('#touch')).toBeVisible()
  // The strip under the buttons must be empty HUD: every readout is drawn above it.
  const covered = await page.evaluate(() => {
    const g = window.lowSun
    g.autopilot = true
    g.frame(0.016)
    const c = document.querySelector<HTMLCanvasElement>('#hud')!
    const k = c.height / c.offsetHeight
    let n = 0
    for (const b of document.querySelectorAll('#touch button')) {
      const r = b.getBoundingClientRect()
      const d = c.getContext('2d')!.getImageData(r.left * k, r.top * k, r.width * k, r.height * k)
      for (let i = 3; i < d.data.length; i += 4) if (d.data[i]) n++
    }
    return n
  })
  expect(covered).toBe(0)
})
