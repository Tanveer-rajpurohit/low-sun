import type { MapId } from '../world/maps'

export interface Settings {
  volume: number
  muted: boolean
  invert: boolean
  sensitivity: number
  quality: 'auto' | 'High' | 'Medium' | 'Low'
}
export interface Save {
  settings: Settings
  found: Partial<Record<MapId, string[]>>
  best: Partial<Record<MapId, { time: number; splits: number[]; ghost: number[] }>>
  score: Partial<Record<MapId, number>>
  /** Whether the controls have been shown once */
  taught: boolean
}
const KEY = 'low-sun'
const fresh = (): Save => ({
  settings: { volume: 0.7, muted: false, invert: false, sensitivity: 1, quality: 'auto' },
  found: {},
  best: {},
  score: {},
  taught: false,
})

/** Storage may be blocked or hold something odd; the game plays on regardless. */
export function loadSave(): Save {
  const base = fresh()
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>
    return { ...base, ...raw, settings: { ...base.settings, ...raw.settings } }
  } catch {
    return base
  }
}
export function writeSave(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Nothing useful to do: this visit simply is not remembered.
  }
}
