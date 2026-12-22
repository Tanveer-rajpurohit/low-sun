import './style.css'
import { writeSave } from './core/save'
import { Game, type Mode, type Phase, type Result } from './game'
import { loadModels } from './jet/aircraft'
import { formatTime } from './sim/race'
import { MAP_IDS, MAPS, type MapId } from './world/maps'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const css = (h: number) => `#${h.toString(16).padStart(6, '0')}`

function broken(title: string, text: string) {
  $('loading').hidden = true
  for (const id of ['menu', 'paused', 'results', 'touch']) $(id).hidden = true
  $<HTMLDialogElement>('settings').close()
  document.body.classList.remove('flying')
  $('broken').hidden = false
  $('broken-title').textContent = title
  $('broken-text').textContent = text
  $('reload').focus()
}
$('reload').onclick = () => location.reload()

async function boot() {
  const probe = document.createElement('canvas').getContext('webgl2')
  if (!probe) {
    broken(
      'No 3D here',
      'This browser cannot draw the game. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.',
    )
    return
  }
  probe.getExtension('WEBGL_lose_context')?.loseContext()

  const game = new Game($<HTMLCanvasElement>('view'), $<HTMLCanvasElement>('hud'))
  $('view').addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    game.halt()
    broken(
      'The picture was lost',
      'The graphics card stopped answering. Reload to carry on; your records are safe.',
    )
  })
  const { settings } = game.save
  const bar = (n: number) => {
    $('loading-bar').style.scale = `${n} 1`
  }
  let picked: MapId = 'ember'
  const saved = new URLSearchParams(location.search).get('map') as MapId | null
  if (saved && MAPS[saved]) picked = saved

  // --- Menu ---
  const modes: Record<Mode, { name: string; line: string; record: () => string }> = {
    free: {
      name: 'Free flight',
      line: 'No clock. Five landmarks to find.',
      record: () => `${game.save.found[picked]?.length ?? 0} of 5 found`,
    },
    race: {
      name: 'Slipstream',
      line: 'Race the gates. Low flying fills boost.',
      record: () =>
        game.save.best[picked] ? `Best ${formatTime(game.save.best[picked]!.time)}` : 'No time yet',
    },
    sortie: {
      name: 'Sortie',
      line: 'Four waves. Their ace comes last.',
      record: () => (game.save.score[picked] ? `Best ${game.save.score[picked]}` : 'Not flown yet'),
    },
  }
  const mapButtons = MAP_IDS.map((id, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role', 'radio')
    b.dataset.map = id
    b.append(MAPS[id].name)
    const hour = document.createElement('span')
    hour.textContent = MAPS[id].hour
    b.append(hour)
    b.onclick = () => {
      game.audio.unlock()
      if (id !== picked) void choose(id)
    }
    b.onkeydown = (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
      if (!d) return
      e.preventDefault()
      const next = mapButtons[(i + d + MAP_IDS.length) % MAP_IDS.length]
      next.focus()
      next.click()
    }
    $('maps').append(b)
    return b
  })
  const records = new Map<Mode, HTMLElement>()
  for (const [mode, m] of Object.entries(modes) as [Mode, (typeof modes)['free']][]) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.mode = mode
    const name = document.createElement('strong')
    name.textContent = m.name
    const line = document.createElement('span')
    line.textContent = m.line
    const record = document.createElement('span')
    records.set(mode, record)
    b.append(name, line, record)
    b.onclick = () => {
      if (game.phase !== 'menu') return
      game.audio.unlock()
      game.audio.click()
      game.input.lock()
      void game.play(mode)
    }
    $('modes').append(b)
  }
  const describe = () => {
    const def = MAPS[picked]
    $('map-name').textContent = def.name
    $('map-blurb').textContent = def.blurb
    document.documentElement.style.setProperty('--ink', css(def.palette.ink))
    document.documentElement.style.setProperty('--paper', css(def.palette.paper))
    mapButtons.forEach((b, i) => {
      const on = MAP_IDS[i] === picked
      b.setAttribute('aria-checked', String(on))
      b.tabIndex = on ? 0 : -1
    })
    for (const [mode, el] of records) el.textContent = modes[mode].record()
  }
  let queued: MapId | null = null
  let busy = false
  /** Quick changes of mind only load the last place asked for. */
  const choose = async (id: MapId) => {
    picked = id
    queued = id
    describe()
    if (busy) return
    busy = true
    try {
      while (queued) {
        const next: MapId = queued
        queued = null
        await game.toMenu(next)
      }
    } finally {
      busy = false
    }
  }

  // --- Screens follow the game's phase ---
  const show = (phase: Phase, result?: Result) => {
    document.body.classList.toggle('flying', phase === 'flying' || phase === 'crashed')
    $('menu').hidden = !(phase === 'menu' || (phase === 'loading' && busy))
    $('paused').hidden = phase !== 'paused'
    $('results').hidden = phase !== 'results'
    shownAt = performance.now()
    showPads()
    for (const el of document.querySelectorAll<HTMLElement>('.arms'))
      el.hidden = game.mode !== 'sortie'
    if (phase === 'menu') describe()
    if (phase === 'paused') $('resume').focus()
    if (phase === 'results' && result) {
      const race = result.mode === 'race'
      $('result-title').textContent = race
        ? result.record
          ? 'New best'
          : 'Finished'
        : result.won
          ? 'Sky is yours'
          : 'Shot down'
      $('result-figure').textContent = race ? formatTime(result.time!) : String(result.score)
      const missed = result.missed ? `${result.missed} missed. ` : ''
      $('result-note').textContent = race
        ? `${missed}${result.record ? 'Your ghost will fly this run next time.' : `Your best is ${formatTime(result.best!)}.`}`
        : `${result.kills} shot down. ${result.record ? 'Your best yet.' : `Your best is ${result.best}.`}`
      $('retry').focus()
    }
  }
  game.onPhase = show
  $('resume').onclick = () => game.resume()
  $('again').onclick = $('retry').onclick = () => game.restart()
  $('leave').onclick = $('done').onclick = () => void choose(game.map)

  // --- Settings ---
  const dialog = $<HTMLDialogElement>('settings')
  const volume = $<HTMLInputElement>('volume')
  const sensitivity = $<HTMLInputElement>('sensitivity')
  const invert = $<HTMLInputElement>('invert')
  const quality = [...document.querySelectorAll<HTMLInputElement>('[name=quality]')]
  const open = () => {
    game.audio.unlock()
    volume.value = String(settings.muted ? 0 : settings.volume)
    sensitivity.value = String(settings.sensitivity)
    invert.checked = settings.invert
    for (const q of quality) q.checked = q.value === settings.quality
    dialog.showModal()
  }
  $('open-settings').onclick = $('paused-settings').onclick = open
  volume.oninput = () => {
    settings.volume = Number(volume.value)
    settings.muted = false
    game.audio.applyVolume()
  }
  sensitivity.oninput = () => {
    settings.sensitivity = Number(sensitivity.value)
  }
  invert.onchange = () => {
    settings.invert = invert.checked
  }
  for (const q of quality) q.onchange = () => game.setQuality(q.value)
  dialog.onclose = () => writeSave(game.save)

  // --- Touch buttons ---
  for (const b of document.querySelectorAll<HTMLElement>('#touch button')) {
    const { hold, tap, roll } = b.dataset
    b.onpointerdown = (e) => {
      e.preventDefault()
      if (hold) {
        b.setPointerCapture(e.pointerId)
        game.input.press(hold, true)
      }
      if (roll) game.input.requestRoll(game.input.controls.steerX < 0 ? -1 : 1)
      if (tap) game.input.onAction(tap as 'camera' | 'pause')
    }
    if (hold) b.onpointerup = b.onpointercancel = () => game.input.press(hold, false)
  }
  const showPads = () => {
    $('touch').hidden = !(
      game.input.usingTouch &&
      (game.phase === 'flying' || game.phase === 'crashed')
    )
  }
  game.input.onDevice = () => {
    showPads()
    game.measurePads()
  }

  // --- Gamepad on menus ---
  let shownAt = 0
  game.input.onMenu = (move) => {
    // A thumb still working the guns must not press the first button that appears.
    if (performance.now() - shownAt < 600) return
    const root = $<HTMLDialogElement>('settings').open ? $('settings') : $('ui')
    const all = [...root.querySelectorAll<HTMLElement>('button, input')].filter(
      (e) => e.offsetParent && e.tabIndex >= 0,
    )
    const at = all.indexOf(document.activeElement as HTMLElement)
    if (move === 0 && at >= 0) all[at].click()
    else all[at < 0 ? 0 : (at + (move || 1) + all.length) % all.length]?.focus()
  }

  describe()
  try {
    await Promise.all([document.fonts.load('18px Handjet'), loadModels((n) => bar(n * 0.25))])
    game.ready()
    await game.stage.load(picked, (n) => bar(0.25 + n * 0.75))
    game.start()
    await choose(picked)
  } catch (error) {
    console.error(error)
    broken('Could not load', 'Something did not arrive. Check your connection and reload.')
    return
  }
  $('loading').hidden = true
  // A handle for the automated checks and for poking at the game while developing.
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('test'))
    Object.assign(window, { lowSun: game })
}
void boot()
