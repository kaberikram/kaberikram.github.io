// The director. Given a Command it decides where every card goes, where the
// camera looks, and what the URL says. Everything that changes the board goes
// through apply(), so there is one place to reason about a view.

import { CARD, LAYOUTS, boundsOf, fan, shapeFor, stack } from '../board/layouts.js'
import { HOME, fromHash, hasFilter, sameView, sanitizeCommand, select, toHash, vocabOf } from './command.js'
import { getSettings, isLean, reducedMotion } from '../settings.js'
import { MAX_SCALE, MIN_SCALE } from '../core/camera.js'
import { hashString } from '../util.js'

const SEED = 7
// How far a focused card steps toward the camera.
const FOCUS_STEP = 60

export function createDirector({ content, board, camera, ticker }) {
  const vocab = vocabOf(content)
  const works = content.works
  // Content can name the cards the home board shows (the /sauces/ page has
  // hundreds; home is a sample of each group). The rest wait out of sight
  // until a search or a filter calls them.
  const homeIds = Array.isArray(content.home) ? new Set(content.home) : null
  const homeWorks = homeIds ? works.filter((work) => homeIds.has(work.id)) : works
  const search = typeof content.search === 'function' ? content.search : null
  const listeners = new Set()

  // Screen space the camera keeps clear: the header above, the bar below.
  let inset = { top: 64, right: 0, bottom: 104, left: 0 }
  let state = { command: { ...HOME, tags: [] }, results: [], focus: null, panel: null }
  // Poses of the current view before any card is focused.
  let base = new Map()
  // Where the visitor dropped cards they picked up. Cleared when the view changes.
  const moved = new Map()

  function layoutOptions() {
    const s = getSettings()
    const freeW = camera.view.w - inset.left - inset.right
    const freeH = camera.view.h - inset.top - inset.bottom
    return { seed: SEED, spread: s.spread, depth: s.depth, kinds: content.kinds, shape: shapeFor(freeW, freeH) }
  }

  // The home board is spaced as it will be seen, and how it is seen depends on
  // where the camera has to stand to fit it. Settle the two against each other:
  // lay out, see where the camera lands, lay out again from there.
  function homeBoard(opts) {
    if (narrow()) return phoneBoard(opts)
    let out = LAYOUTS.scatter(homeWorks, opts)
    for (let i = 0; i < 4; i++) {
      const cam = camera.fit(out.bounds, { inset, pad: 0.92, minScale: homeMinScale(), maxScale: 1.12, zRef: out.bounds.z })
      if (Math.abs(cam.z - (opts.from ?? -800)) < 4) break
      opts = { ...opts, from: cam.z }
      out = LAYOUTS.scatter(homeWorks, opts)
    }
    return out
  }

  // A phone's home: two to a row in the proud order, each card a little off
  // square and at its own depth so it still reads as a board, and big enough
  // for its window to show. Scattered, eight cards had to shrink to fit.
  function phoneBoard(opts) {
    const order = Array.isArray(content.home) ? content.home : []
    const ranked = [...homeWorks].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    const out = LAYOUTS.grid(ranked, { ...opts, cols: 2 })
    for (const [id, pose] of out.poses) {
      const h = hashString(id)
      pose.r = ((h % 7) - 3) * 0.6
      pose.z = ((h >> 4) % 5) * 12 - 24
      pose.x += ((h >> 8) % 5) * 3 - 6
    }
    return { ...out, bounds: boundsOf(out.poses.values()) }
  }

  function homeMinScale() {
    return (narrow() ? 112 : 96) / CARD.w
  }

  // Cards the view leaves out (only when content names a home set) fade
  // where they are.
  function hideRest(poses) {
    if (!homeIds) return poses
    for (const work of works) {
      if (poses.has(work.id)) continue
      const at = board.pose(work.id)
      poses.set(work.id, { ...at, o: 0, dim: true })
    }
    return poses
  }

  function buildView(cmd) {
    const opts = layoutOptions()
    let selected = select(works, cmd, search)
    if (!hasFilter(cmd) && homeIds) selected = selected.filter((work) => homeIds.has(work.id))
    const results = selected.map((work) => work.id)

    if (!hasFilter(cmd)) {
      const out = cmd.layout === 'scatter' ? homeBoard(opts) : LAYOUTS[cmd.layout](selected, opts)
      return { poses: hideRest(out.poses), labels: out.labels, bounds: out.bounds, results }
    }

    // Everything at once, or one whole group: the board itself, clustered by
    // group (or by the group's own sections), with nothing sunk behind it.
    const kind = cmd.kind ? content.kinds.find((k) => k.id === cmd.kind) : null
    const whole = cmd.layout === 'scatter' && !cmd.tags.length && !cmd.query && !cmd.limit && !cmd.years
    if (whole && (cmd.all || kind)) {
      const groupOpts = kind && kind.subs ? { ...opts, kinds: kind.subs, key: 'sub' } : opts
      const out = LAYOUTS.scatter(selected, groupOpts)
      return { poses: hideRest(out.poses), labels: out.labels, bounds: out.bounds, results }
    }

    // A filtered view: the matches step forward together, near where they
    // already were, and everything else sinks back into the board.
    const home = homeBoard(opts)
    let ox = 0
    let oy = 0
    let at = 0
    for (const id of results) {
      const pose = home.poses.get(id)
      if (!pose) continue
      ox += pose.x
      oy += pose.y
      at += 1
    }
    const origin = at ? { x: ox / at, y: oy / at } : { x: 0, y: 0 }
    const front = cmd.layout === 'scatter'
      ? fan(selected, { ...opts, origin })
      : LAYOUTS[cmd.layout](selected, { ...opts, origin })
    const poses = new Map()
    for (const [id, pose] of home.poses) {
      poses.set(id, { ...pose, z: pose.z - 700, o: 0.34, dim: true })
    }
    for (const [id, pose] of front.poses) poses.set(id, pose)
    return { poses: hideRest(poses), labels: front.labels, bounds: front.bounds, results }
  }

  // The focused card stays where it lives and takes one small step toward
  // you. The camera travels to it; the card is not fetched to the camera.
  function withFocus(poses, id) {
    if (!id) return poses
    const out = new Map()
    for (const [key, pose] of poses) {
      if (key === id) out.set(key, { ...pose, z: pose.z + FOCUS_STEP, r: 0, o: 1, dim: false, focus: true })
      else out.set(key, pose)
    }
    return out
  }

  // Tell the camera what it is looking at and how far it may travel.
  function aimCamera(view, poses, focus, still) {
    let near = -Infinity
    let far = Infinity
    let sum = 0
    for (const id of view.results) {
      const pose = poses.get(id)
      near = Math.max(near, pose.z)
      far = Math.min(far, pose.z)
      sum += pose.z
    }
    const middle = view.results.length ? sum / view.results.length : 0
    camera.setPivot(focus ? poses.get(focus).z : middle, { immediate: still })
    // The room is seen a little from one side. Looking at one work, it squares
    // up so the work is read straight on.
    const tilt = focus ? 0 : getSettings().roomTilt
    camera.setRoom(tilt * 0.3, -tilt, { immediate: still })
    // Back far enough to see everything; in until the farthest card is close.
    const P = camera.perspective
    camera.setRange(P - P / MIN_SCALE - near, P - P / MAX_SCALE - far)
  }

  function narrow() {
    return isLean() || camera.view.w < 700
  }

  function frameCard(pose) {
    const w = CARD.w * pose.s
    const h = CARD.h * pose.s
    const freeW = camera.view.w - inset.left - inset.right
    const freeH = camera.view.h - inset.top - inset.bottom
    const targetW = narrow() ? freeW * 0.84 : Math.min(freeW * 0.44, 640)
    const scale = Math.min(targetW / w, (freeH * 0.8) / h)
    return camera.fit(
      { x: pose.x - w / 2, y: pose.y - h / 2, w, h },
      { inset, pad: 1, minScale: scale, maxScale: scale, zRef: pose.z },
    )
  }

  // The room's angle swings near works one way and far ones the other, so a
  // view framed square-on can spill off the screen. Look at where every card
  // will really land and step back or sideways until they all fit.
  function settle(cam, view, poses) {
    const freeW = camera.view.w - inset.left - inset.right
    const freeH = camera.view.h - inset.top - inset.bottom
    const midX = inset.left + freeW / 2
    const midY = inset.top + freeH / 2
    const P = camera.perspective
    let next = { ...cam }
    for (let i = 0; i < 5; i++) {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const id of view.results) {
        const pose = poses.get(id)
        const hw = (CARD.w * pose.s) / 2
        const hh = (CARD.h * pose.s) / 2
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const at = camera.projectFrom(next, pose.x + sx * hw, pose.y + sy * hh, pose.z)
          minX = Math.min(minX, at.x)
          maxX = Math.max(maxX, at.x)
          minY = Math.min(minY, at.y)
          maxY = Math.max(maxY, at.y)
        }
      }
      if (!Number.isFinite(minX)) break
      const distance = Math.max(200, P - camera.pivot - next.z)
      const fits = Math.min(1, (freeW * 0.95) / (maxX - minX), (freeH * 0.95) / (maxY - minY))
      const scale = P / distance
      next = {
        ...next,
        x: next.x + ((minX + maxX) / 2 - midX) / scale,
        y: next.y + ((minY + maxY) / 2 - midY) / scale,
        z: next.z - (distance / fits - distance),
      }
    }
    return next
  }

  // Frame the cards in front. If that would make them too small to read (a
  // phone showing the whole board), open on the first card with its
  // neighbours around it instead, and let the visitor wander from there.
  function frameView(view, poses) {
    const minScale = homeMinScale()
    const cam = camera.fit(view.bounds, { inset, pad: 0.92, minScale, maxScale: 1.12, zRef: view.bounds.z })
    const first = poses.get(view.results[0])
    if (!cam.clamped || !first) return settle(cam, view, poses)
    const cameraZ = camera.zForScale(minScale * 1.28, 0)
    const scale = camera.scaleAt(first.z, cameraZ)
    const w = CARD.w * first.s
    const h = CARD.h * first.s
    const near = camera.fit(
      { x: first.x - w / 2, y: first.y - h / 2, w, h },
      { inset, pad: 1, minScale: scale, maxScale: scale, zRef: first.z },
    )
    // The room's angle moves that card off centre; slide until it is back.
    const midX = inset.left + (camera.view.w - inset.left - inset.right) / 2
    const midY = inset.top + (camera.view.h - inset.top - inset.bottom) / 2
    for (let i = 0; i < 4; i++) {
      const at = camera.projectFrom(near, first.x, first.y, first.z)
      near.x += (at.x - midX) / scale
      near.y += (at.y - midY) / scale
    }
    return near
  }

  function writeUrl(cmd, mode) {
    const hash = toHash(cmd)
    if (mode === 'none') return
    const url = `${location.pathname}${location.search}${hash}`
    if (mode === 'push' && hash !== location.hash) history.pushState(null, '', url)
    else history.replaceState(null, '', url)
  }

  function notify() {
    for (const fn of listeners) fn(state)
  }

  // A valid Command and the view it produces. A filter that matches nothing
  // falls back to everything, so the board is never empty.
  function resolve(raw) {
    let cmd = sanitizeCommand(raw, vocab)
    // A link straight to one card the view does not hold: show it with the
    // cards related to it (the search answers an id with its neighbours).
    if (search && typeof cmd.focus === 'string' && cmd.focus !== 'first' && !hasFilter(cmd) && homeIds && !homeIds.has(cmd.focus)) {
      cmd = sanitizeCommand({ ...cmd, query: cmd.focus }, vocab)
    }
    let view = buildView(cmd)
    if (!view.results.length) {
      cmd = sanitizeCommand({ layout: cmd.layout }, vocab)
      view = buildView(cmd)
    }
    cmd.focus = (cmd.focus === 'first' ? view.results[0] : cmd.focus) || null
    return { cmd, view }
  }

  // url: 'push' adds a Back step, 'replace' rewrites the current one, 'none'
  // leaves the address alone (used when the address itself caused the change).
  function apply(raw, { url = 'push', stagger = true, forceStagger = false, keepCamera = false, instant = false, panel = null } = {}) {
    const { cmd, view } = resolve(raw)
    const focus = cmd.focus

    const changed = !sameView(cmd, state.command)
    if (changed) moved.clear()
    for (const [id, spot] of moved) {
      const pose = view.poses.get(id)
      if (pose) view.poses.set(id, { ...pose, x: spot.x, y: spot.y })
    }
    base = view.poses
    const poses = withFocus(base, focus)
    const still = instant || reducedMotion()

    // Labels organise the board from a distance. Up close on one card they
    // would fill the screen, so they step out while a card is focused.
    const labels = focus
      ? view.labels.map((label) => ({ ...label, pose: { ...label.pose, o: 0 } }))
      : view.labels

    board.setTargets(poses, {
      labels,
      order: view.results,
      stagger: (changed || forceStagger) && stagger && !still ? getSettings().stagger : 0,
      instant: still,
    })

    aimCamera(view, poses, focus, still)
    if (!keepCamera) {
      const cam = focus ? frameCard(poses.get(focus)) : frameView(view, poses)
      if (still) camera.jump(cam)
      else camera.to(cam, { arc: true })
    }

    state = { command: cmd, results: view.results, focus: focus || null, panel }
    writeUrl(cmd, url)
    ticker.wake()
    notify()
    return state
  }

  const director = {
    apply,

    getState() {
      return state
    },

    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },

    setInset(next) {
      inset = { ...inset, ...next }
    },

    // First paint: the cards start as one pile where the view will be, then
    // deal out to their places.
    deal() {
      const asked = fromHash(location.hash, vocab)
      if (reducedMotion()) {
        apply(asked, { url: 'replace', instant: true })
        return
      }
      const { cmd, view } = resolve(asked)
      const poses = withFocus(view.poses, cmd.focus)
      aimCamera(view, poses, cmd.focus, true)
      const cam = cmd.focus ? frameCard(poses.get(cmd.focus)) : frameView(view, poses)
      camera.jump(cam)
      const sorted = [...works].sort((a, b) => a.proud - b.proud)
      const pile = stack(sorted.slice(0, 80), { seed: SEED, origin: { x: cam.x, y: cam.y } })
      const start = new Map()
      for (const [id, pose] of pile.poses) start.set(id, { ...pose, o: 0 })
      for (const work of works) {
        if (!start.has(work.id)) start.set(work.id, { x: cam.x, y: cam.y, z: -400, r: 0, s: 1, o: 0 })
      }
      board.jump(start)
      // The pile is not a view, so the first deal is staggered even though the
      // view itself is unchanged: the proudest cards leave the pile first.
      apply(cmd, { url: 'replace', keepCamera: true, forceStagger: true })
    },

    focus(id) {
      if (!vocab.ids.has(id) || id === state.focus) return
      // Stepping from card to card is one Back step, not one per card.
      apply({ ...state.command, focus: id }, { url: state.focus ? 'replace' : 'push' })
    },

    unfocus({ keepCamera = false } = {}) {
      if (!state.focus) return
      apply({ ...state.command, focus: null }, { keepCamera })
    },

    // Move focus to the nearest card in a direction (arrow keys).
    stepFocus(dx, dy) {
      const pool = hasFilter(state.command) ? state.results : homeWorks.map((work) => work.id)
      const from = state.focus ? base.get(state.focus) : camera.target
      let best = null
      let bestCost = Infinity
      for (const id of pool) {
        if (id === state.focus) continue
        const pose = base.get(id)
        const vx = pose.x - from.x
        const vy = pose.y - from.y
        const along = vx * dx + vy * dy
        if (along <= 8) continue
        const across = Math.abs(vx * dy - vy * dx)
        const cost = along + across * 2.2
        if (cost < bestCost) {
          bestCost = cost
          best = id
        }
      }
      if (best) director.focus(best)
      else if (!state.focus && pool.length) director.focus(pool[0])
    },

    // Step through the current results in order.
    next(delta) {
      const list = state.results
      if (!list.length) return
      const at = list.indexOf(state.focus)
      const index = at < 0 ? 0 : (at + delta + list.length) % list.length
      director.focus(list[index])
    },

    setLayout(name) {
      apply({ ...state.command, layout: name, focus: null })
    },

    home() {
      apply(HOME)
    },

    // A side panel (about, contact) shown by the bar. It is not part of the
    // view or the URL, so it never changes the board.
    setPanel(name) {
      if (name === state.panel) return
      state = { ...state, panel: name }
      notify()
    },

    // One step out: close a panel, leave a focused card, then leave a filtered
    // or rearranged view, then nothing.
    back() {
      if (state.panel) director.setPanel(null)
      else if (state.focus) director.unfocus()
      else if (toHash(state.command) !== '') director.home()
    },

    // Remember where a picked-up card was dropped.
    moveCard(id, x, y) {
      moved.set(id, { x, y })
      const pose = base.get(id)
      if (pose) base.set(id, { ...pose, x, y })
    },

    // The pose a card should rest in right now (used when a drag ends).
    restPose(id) {
      return withFocus(base, state.focus).get(id)
    },

    // Same view again after a resize or a settings change.
    reframe({ instant = false } = {}) {
      apply(state.command, { url: 'none', stagger: false, instant, panel: state.panel })
    },
  }

  addEventListener('popstate', () => {
    apply(fromHash(location.hash, vocab), { url: 'none' })
  })
  addEventListener('hashchange', () => {
    if (toHash(state.command) !== location.hash) apply(fromHash(location.hash, vocab), { url: 'none' })
  })

  return director
}
