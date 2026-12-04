// The board's engine, shared by every page that hangs cards in the room (the
// work board and /sauces/). Pages bring their own content and bar; this wires
// the camera, the cards, the director, the hands and the per-frame order.

import { LAYOUT_KEYS, getSettings, subscribe } from '../settings.js'
import { createTicker } from '../core/spring.js'
import { createCamera } from '../core/camera.js'
import { createBoard } from './board.js'
import { initInput } from './input.js'
import { createDirector } from '../brain/director.js'

// The backdrop's horizon is far away: it slides when the view turns (about
// 14px a degree at this lens) and stays put when the camera travels.
const HORIZON = 14
const HORIZON_MAX = 130

export function createEngine({ content, stage, world, field }) {
  const settings = getSettings()
  const ticker = createTicker()

  const camera = createCamera({
    perspective: 800,
    stiffness: settings.camStiffness,
    damping: settings.camDamping,
  })
  camera.resize(innerWidth, innerHeight)
  camera.setBank(settings.bank)
  camera.setGlide(settings.glide)
  stage.style.perspective = `${camera.perspective}px`

  const board = createBoard({ world, content })
  const director = createDirector({ content, board, camera, ticker })
  const input = initInput({ stage, camera, board, director, ticker })

  // The backdrop's offset is set on the backdrop itself. A custom property on
  // <html> would be inherited by every element on the page, so each change
  // would restyle every card.
  let roomX = null
  let roomY = null
  const turnRoom = () => {
    const { rx, ry } = camera.lean
    const x = Math.round(Math.max(-HORIZON_MAX, Math.min(HORIZON_MAX, -ry * HORIZON)))
    const y = Math.round(Math.max(-HORIZON_MAX, Math.min(HORIZON_MAX, rx * HORIZON)))
    if (x === roomX && y === roomY) return
    roomX = x
    roomY = y
    field.style.setProperty('--room-x', `${x}px`)
    field.style.setProperty('--room-y', `${y}px`)
  }

  // Order matters: the camera moves, the held card is re-seated under the
  // pointer, then every card advances.
  ticker.add((dt) => {
    const moving = camera.step(dt)
    world.style.transform = camera.transform()
    turnRoom()
    return moving
  })
  ticker.add(() => input.step())
  ticker.add((dt) => {
    const moving = board.step(dt)
    // What is in focus: the work being looked at, or with none chosen, the
    // nearest works. So the proudest pieces up front are always sharp and the
    // room softens only with distance. Only cards that are on the board count.
    let focal = camera.distanceTo(camera.pivot)
    if (!director.getState().focus) {
      let nearest = Infinity
      for (const node of board.lit) {
        if (!node.isCard) continue
        const d = camera.distanceTo(node.sp.value[2])
        if (d > 200 && d < nearest) nearest = d
      }
      if (nearest < Infinity) focal = Math.min(focal, nearest * 1.2)
    }
    const { rx, ry } = camera.lean
    board.look((z) => camera.distanceTo(z), focal, {
      project: (x, y, z) => camera.worldToScreen(x, y, z),
      cx: camera.view.w / 2,
      cy: camera.view.h / 2,
      w: camera.view.w,
      h: camera.view.h,
      rx,
      ry,
    })
    return moving
  })

  subscribe((next, changed) => {
    camera.setSpring(next.camStiffness, next.camDamping)
    camera.setBank(next.bank)
    camera.setGlide(next.glide)
    board.syncSprings()
    board.syncEdges()
    if (changed.some((key) => LAYOUT_KEYS.includes(key))) director.reframe()
    ticker.wake()
  })

  // Keep keyboard focus on the card the board is showing, so Tab carries on
  // from there. preventScroll: the camera already brought it into view.
  director.subscribe((state) => {
    if (!state.focus) return
    // Never pull focus out of the bar: the board previews while you type.
    if (document.activeElement && document.activeElement.closest('#bar')) return
    const el = board.cards.get(state.focus)?.el
    if (el && document.activeElement !== el) el.focus({ preventScroll: true })
  })

  world.style.transform = camera.transform()

  return { camera, board, director, input, ticker }
}
