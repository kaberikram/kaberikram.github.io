// What distance and position do to a card, as plain functions. No DOM, so the
// tests can pin each rule down in Node.

import { clamp } from '../util.js'
import { CARD } from './layouts.js'

// A card closer to the eye than NEAR_HIDE is invisible; it fades in over the
// next NEAR_FADE units.
export const NEAR_HIDE = 110
export const NEAR_FADE = 240

// Share of a card's opacity left after the camera's nearness fade, in steps of
// a twentieth so it is not rewritten every frame.
export function nearOf(distance) {
  return Math.round(clamp((distance - NEAR_HIDE) / NEAR_FADE, 0, 1) * 20) / 20
}

// Octaves beyond (+) or in front of (-) the focal distance.
export function beyondOf(distance, focal) {
  return Math.log2(Math.max(1, distance) / Math.max(1, focal))
}

// Seven depth steps, 6 sharp and near, 0 far and hazy.
export function liftOf(beyond) {
  return clamp(Math.round(4 - beyond * 3.4), 0, 6)
}

// Well in front of what is being looked at: out of focus, see-through.
export function isFore(beyond) {
  return beyond < -0.7
}

// Far cards give up the room's walls and the blur and draw the way the phone
// does (cards.css, .is-far). Ink thins with distance, so far detail never turns
// to noise. Two thresholds so a card sitting on the line does not flicker
// between the two looks as the camera creeps.
export const FAR_AT = 1
export const NEAR_AGAIN = 3

export function isFar(was, lift) {
  if (lift <= FAR_AT) return true
  if (lift >= NEAR_AGAIN) return false
  return was
}

// Is a card (screen centre `at`, drawn at `size` times its own size) well
// outside the screen? "Well" is half a screen on every side, so a card is
// ready before it slides into view and nothing visible is ever dropped.
export const REACH = 0.5

export function farOffscreen(at, size, view) {
  const halfW = (CARD.w * size) / 2
  const halfH = (CARD.h * size) / 2
  const reachX = view.w * REACH
  const reachY = view.h * REACH
  return at.x + halfW < -reachX || at.x - halfW > view.w + reachX || at.y + halfH < -reachY || at.y - halfH > view.h + reachY
}
