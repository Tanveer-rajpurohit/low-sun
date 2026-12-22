import { Quaternion, Vector3 } from 'three'
import { clamp, damp, wrapAngle } from '../core/math'

/** What a pilot asks for. Every input device and the autopilot produce this. */
export interface Controls {
  /** -1 left .. 1 right */
  steerX: number
  /** -1 nose down .. 1 nose up */
  steerY: number
  boost: boolean
  brake: boolean
  /** -1, 0 or 1: starts an evasive roll that way */
  roll: number
}

export const neutralControls = (): Controls => ({
  steerX: 0,
  steerY: 0,
  boost: false,
  brake: false,
  roll: 0,
})

export interface FlightState {
  pos: Vector3
  quat: Quaternion
  speed: number
  /** Boost fuel, 0..1 */
  boost: number
  boosting: boolean
  braking: boolean
  /** Smoothed stick, also drives the moving surfaces on the model */
  stickX: number
  stickY: number
  /** Seconds left in an evasive roll, and its direction */
  rollTime: number
  rollDir: number
  g: number
}

export const FLIGHT = {
  cruise: 190,
  min: 105,
  max: 360,
  boostSpeed: 330,
  pitchRate: 1.15,
  yawRate: 0.62,
  maxBank: 1.25,
  rollDuration: 0.65,
  boostDrain: 0.24,
  boostRegen: 0.05,
  step: 1 / 120,
} as const

export const FORWARD = new Vector3(0, 0, -1)
const UP = new Vector3(0, 1, 0)
const fwd = new Vector3()
const right = new Vector3()
const up = new Vector3()
const dq = new Quaternion()

export function createFlight(pos: Vector3, heading: number): FlightState {
  return {
    pos: pos.clone(),
    quat: new Quaternion().setFromAxisAngle(UP, heading),
    speed: FLIGHT.cruise,
    boost: 0.6,
    boosting: false,
    braking: false,
    stickX: 0,
    stickY: 0,
    rollTime: 0,
    rollDir: 0,
    g: 1,
  }
}

/** Bank angle in radians, positive when the right wing is down. */
export function bankOf(q: Quaternion) {
  right.set(1, 0, 0).applyQuaternion(q)
  up.set(0, 1, 0).applyQuaternion(q)
  return Math.atan2(-right.y, up.y)
}
export function pitchOf(q: Quaternion) {
  return Math.asin(clamp(fwd.copy(FORWARD).applyQuaternion(q).y, -1, 1))
}
/** Compass heading in radians, 0 = north (-Z), clockwise. */
export function headingOf(q: Quaternion) {
  fwd.copy(FORWARD).applyQuaternion(q)
  const h = Math.atan2(fwd.x, -fwd.z)
  return h < 0 ? h + Math.PI * 2 : h
}

/**
 * One fixed step. The player points the nose; the jet banks itself into the
 * turn and levels out after. Near vertical, levelling fades out, so pulling up
 * over the top is a half loop: the jet rolls upright facing the way it came.
 */
export function stepFlight(s: FlightState, c: Controls, dt: number) {
  s.stickX = damp(s.stickX, clamp(c.steerX, -1, 1), 7, dt)
  s.stickY = damp(s.stickY, clamp(c.steerY, -1, 1), 7, dt)

  if (c.roll !== 0 && s.rollTime <= 0) {
    s.rollTime = FLIGHT.rollDuration
    s.rollDir = Math.sign(c.roll)
  }

  // Tighter turns when slow, wider when fast.
  const agility = clamp(1.25 - (s.speed - FLIGHT.min) / 620, 0.8, 1.3) * (c.brake ? 1.2 : 1)
  const pitch = s.stickY * FLIGHT.pitchRate * agility
  const yaw = s.stickX * FLIGHT.yawRate * agility

  fwd.copy(FORWARD).applyQuaternion(s.quat)
  const level = Math.sqrt(Math.max(0, 1 - fwd.y * fwd.y))

  dq.setFromAxisAngle(UP, -yaw * dt)
  s.quat.premultiply(dq)
  right.set(1, 0, 0)
  dq.setFromAxisAngle(right, pitch * dt)
  s.quat.multiply(dq)

  if (s.rollTime > 0) {
    s.rollTime = Math.max(0, s.rollTime - dt)
    dq.setFromAxisAngle(FORWARD, s.rollDir * ((Math.PI * 2) / FLIGHT.rollDuration) * dt)
    s.quat.multiply(dq)
  } else {
    const error = wrapAngle(s.stickX * FLIGHT.maxBank - bankOf(s.quat))
    const rate = clamp(error * 5.5, -3.6, 3.6) * clamp(level * 1.6 - 0.25, 0, 1)
    dq.setFromAxisAngle(FORWARD, rate * dt)
    s.quat.multiply(dq)
  }
  s.quat.normalize()

  s.braking = c.brake
  s.boosting = c.boost && !c.brake && s.boost > (s.boosting ? 0 : 0.06)
  s.boost = clamp(s.boost + (s.boosting ? -FLIGHT.boostDrain : FLIGHT.boostRegen) * dt, 0, 1)

  const target = s.braking ? FLIGHT.min + 15 : s.boosting ? FLIGHT.boostSpeed : FLIGHT.cruise
  s.speed = damp(s.speed, target, s.boosting ? 1.5 : s.braking ? 1.3 : 0.55, dt)
  // Climbing costs speed and diving gives it back.
  s.speed = clamp(s.speed - fwd.y * 34 * dt, FLIGHT.min, FLIGHT.max)

  fwd.copy(FORWARD).applyQuaternion(s.quat)
  s.pos.addScaledVector(fwd, s.speed * dt)
  if (s.rollTime > 0) {
    right.crossVectors(fwd, UP).normalize()
    s.pos.addScaledVector(right, s.rollDir * 42 * dt)
  }
  const turn = Math.hypot(pitch, yaw * level)
  s.g = damp(s.g, 1 + Math.sign(pitch || 1) * ((turn * s.speed) / 9.81) * 0.32, 6, dt)
}

/**
 * Turns the player back at the edge of the map, more firmly the further out.
 * Returns how strongly it is acting, 0..1.
 */
export function boundaryAssist(s: FlightState, c: Controls, radius: number, ceiling: number) {
  let strength = 0
  const dist = Math.hypot(s.pos.x, s.pos.z)
  if (dist > radius) {
    const home = Math.atan2(-s.pos.x, s.pos.z)
    const error = wrapAngle(home - headingOf(s.quat))
    if (Math.abs(error) > 0.5) {
      strength = clamp((dist - radius) / 350, 0, 1)
      c.steerX = c.steerX * (1 - strength) + clamp(error * 1.5, -1, 1) * strength
    }
  }
  if (s.pos.y > ceiling) {
    const k = clamp((s.pos.y - ceiling) / 250, 0, 1)
    const want = clamp((-0.15 - pitchOf(s.quat)) * 2, -1, 1)
    c.steerY = c.steerY * (1 - k) + want * k
    strength = Math.max(strength, k)
  }
  return strength
}

const local = new Vector3()
const inv = new Quaternion()
/** Steers towards a world point. Used by tests, the menu flyby and the ace. */
export function steerTowards(s: FlightState, target: Vector3, out: Controls) {
  local.copy(target).sub(s.pos)
  const flat = Math.hypot(local.x, local.z)
  const heading = Math.atan2(local.x, -local.z)
  const elevation = Math.atan2(local.y, flat)
  out.steerX = clamp(wrapAngle(heading - headingOf(s.quat)) * 2.6, -1, 1)
  // Pitch is asked for in the jet's own frame, so it stays right while banked.
  inv.copy(s.quat).invert()
  local.normalize().applyQuaternion(inv)
  const bank = Math.cos(bankOf(s.quat))
  out.steerY = clamp((elevation - pitchOf(s.quat)) * 3.2 * bank + local.y * 1.2, -1, 1)
  return out
}
