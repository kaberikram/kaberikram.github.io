import test from 'node:test'
import assert from 'node:assert/strict'
import { FAR_AT, NEAR_AGAIN, beyondOf, farOffscreen, isFar, isFore, liftOf, nearOf } from '../app/js/board/depth.js'

test('depth: a card fades in as the camera backs off it, in twentieths', () => {
  assert.equal(nearOf(0), 0)
  assert.equal(nearOf(110), 0)
  assert.equal(nearOf(350), 1)
  assert.equal(nearOf(5000), 1)
  for (let d = 0; d < 500; d += 7) assert.ok(Number.isInteger(nearOf(d) * 20))
})

test('depth: lift runs from 6 (at the focal distance and nearer) down to 0 (far)', () => {
  assert.equal(liftOf(beyondOf(300, 300)), 4)
  assert.equal(liftOf(beyondOf(100, 300)), 6)
  assert.equal(liftOf(beyondOf(300 * 2 ** 3, 300)), 0)
  let last = 7
  for (let d = 50; d < 8000; d *= 1.1) {
    const lift = liftOf(beyondOf(d, 300))
    assert.ok(lift <= last, 'lift never rises with distance')
    last = lift
  }
})

test('depth: only cards well in front of the focus are "fore"', () => {
  assert.ok(isFore(beyondOf(100, 400)))
  assert.ok(!isFore(beyondOf(400, 400)))
  assert.ok(!isFore(beyondOf(1200, 400)))
})

test('depth: far is the cheap look, with a gap so it cannot flicker', () => {
  for (let lift = 0; lift <= FAR_AT; lift++) assert.equal(isFar(false, lift), true)
  for (let lift = NEAR_AGAIN; lift <= 6; lift++) assert.equal(isFar(true, lift), false)
  for (let lift = FAR_AT + 1; lift < NEAR_AGAIN; lift++) {
    assert.equal(isFar(true, lift), true, 'inside the gap a far card stays far')
    assert.equal(isFar(false, lift), false, 'and a near card stays near')
  }
  assert.ok(NEAR_AGAIN - FAR_AT >= 2)
})

test('depth: offscreen means more than half a screen away, never anything in view', () => {
  const view = { w: 1000, h: 800 }
  const at = (x, y) => ({ x, y })
  // Anything touching the screen, or within half a screen of it, is kept.
  for (const [x, y] of [[500, 400], [0, 0], [1000, 800], [-400, 400], [1400, 400], [500, -300], [500, 1100]]) {
    assert.equal(farOffscreen(at(x, y), 1, view), false, `${x},${y}`)
  }
  for (const [x, y] of [[-900, 400], [2100, 400], [500, -900], [500, 1900]]) {
    assert.equal(farOffscreen(at(x, y), 1, view), true, `${x},${y}`)
  }
  // A big card reaches further: its edge is what counts.
  assert.equal(farOffscreen(at(-700, 400), 1, view), true)
  assert.equal(farOffscreen(at(-700, 400), 4, view), false)
})
