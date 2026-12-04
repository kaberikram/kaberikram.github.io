// The board: a DOM element per label and, for each card that is on the board, one
// per card, each driven by springs. A card has no element before it first shows
// and none after it is gone, so the page holds what is in view. It knows nothing
// about what should be shown. The director hands it a pose for every card and it
// moves them there.

import { Springs } from '../core/spring.js'
import { PIC, clamp, escapeHtml, hashString, roughEdge } from '../util.js'
import { imgUrl } from '../content.js'
import { getSettings } from '../settings.js'
import { cue } from '../cue.js'
import { beyondOf, farOffscreen, isFar, isFore, liftOf, nearOf } from './depth.js'

// Spring channels of a node.
const X = 0
const Y = 1
const Z = 2
const R = 3
const S = 4
const O = 5
const TX = 6
const TY = 7

const EPS = [0.05, 0.05, 0.05, 0.01, 0.0008, 0.003, 0.02, 0.02]

// Below this a card is not on the board at all.
const GONE = 0.01

// A card's element, built when the card first has something to show and thrown
// away when it is off the board again. The page holds the cards in view, not
// every card there is (390 on /sauces/). `failed`: its picture did not load
// before, so it is drawn as words from the start.
function cardElement(doc, work, failed, onFail) {
  const el = doc.createElement('article')
  const cover = failed ? null : work.cover
  el.className = `card${cover ? '' : ' is-words'}${work.muted ? ' is-muted' : ''}`
  el.dataset.id = work.id
  el.tabIndex = 0
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', [work.title, work.line, work.when].filter(Boolean).join(', '))
  // Each card drifts on its own slow clock so the board never moves in step.
  const seed = hashString(work.id)
  el.style.setProperty('--drift-time', `${7 + (seed % 50) / 10}s`)
  el.style.setProperty('--drift-delay', `${-((seed >> 8) % 90) / 10}s`)

  // A picture is a window you look into: the work sits on the back wall of a
  // shallow box (pic-back), four inner walls run back to it (pic-side), and
  // the walls are painted with the work's own edge pulled out long, the way a lit
  // room spills onto its own walls.
  // A picture from another site (a bookmark on /sauces/) falls back to words
  // if it fails.
  const remote = Boolean(cover) && /^https?:/.test(cover)
  const sides = ['t', 'r', 'b', 'l'].map((side) => `<i class="pic-side ${side}">${cover ? '<u></u>' : ''}</i>`).join('')
  const words = `<p>${escapeHtml(work.line)}</p>`
  const picture = !cover
    ? `<div class="card-pic">${sides}<div class="pic-back">${words}</div></div>`
    : remote
      ? `<div class="card-pic">${sides}<div class="pic-back"></div></div>`
      : `<div class="card-pic" style="--cover: url('${imgUrl(cover)}')">${sides}<div class="pic-back"><img src="${imgUrl(cover)}" alt="" draggable="false" decoding="async"></div></div>`
  const when = work.when ? `<span>${escapeHtml(work.when)}</span>` : ''
  el.innerHTML = `<div class="card-in">${picture}<div class="card-cap"><b>${escapeHtml(work.title)}</b>${when}</div></div>`
  if (work.video) el.classList.add('is-video')
  if (remote) {
    const url = imgUrl(cover)
    const img = doc.createElement('img')
    img.alt = ''
    img.draggable = false
    img.decoding = 'async'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => el.querySelector('.card-pic').style.setProperty('--cover', `url("${url}")`)
    img.onerror = () => {
      onFail()
      el.classList.add('is-words')
      el.querySelectorAll('.pic-side u').forEach((u) => u.remove())
      el.querySelector('.pic-back').innerHTML = words
    }
    img.src = url
    el.querySelector('.pic-back').append(img)
  }
  return el
}

function labelElement(doc, label) {
  const el = doc.createElement('div')
  el.className = 'label'
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = `<span>${escapeHtml(label.text)}</span>`
  return el
}

// A card's `el` is null while the card is off the board: nothing on the page
// stands for it. Labels keep theirs.
function makeNode(el, work) {
  const sp = new Springs(8, { eps: EPS })
  sp.set(S, 1)
  return {
    work,
    el,
    isCard: Boolean(work),
    sp,
    active: false,
    pending: null,
    delay: 0,
    lift: -1,
    fore: false,
    far: false,
    // On the page and not faded out by nearness.
    shown: !work,
    // Drawn with display:none, whether for being unseen or off screen.
    hidden: undefined,
    culled: false,
    near: 1,
    blocked: false,
    ox: 0,
    oy: 0,
    flags: { dim: false, soft: false, focus: false },
    failed: false,
    rank: 0,
    seed: work ? hashString(work.id) : 0,
  }
}

export function createBoard({ world, content }) {
  const doc = world.ownerDocument
  const cards = new Map()
  const labels = new Map()
  // Every node whose pose is on the board (opacity above GONE). Only these are
  // looked at each frame; a card that is not in here has no element and costs
  // nothing per frame.
  const lit = new Set()
  // Nodes with a spring still moving or a move waiting for its turn.
  const busy = new Set()
  // Cards in stacking order, so an element built late goes where it belongs.
  const stacking = []

  for (const work of [...content.works].sort((a, b) => a.proud - b.proud)) {
    const node = makeNode(null, work)
    node.rank = stacking.length
    stacking.push(node)
    cards.set(work.id, node)
  }

  let edge = -1

  function mount(node) {
    const el = cardElement(doc, node.work, node.failed, () => { node.failed = true })
    node.el = el
    el.style.setProperty('--rough', roughEdge(node.seed, edge))
    el.classList.toggle('is-dim', node.flags.dim)
    el.classList.toggle('is-soft', node.flags.soft)
    el.classList.toggle('is-focus', node.flags.focus)
    if (node.active) el.classList.add('is-moving')
    // Its depth and window are worked out again on its first look().
    node.hidden = undefined
    node.lift = -1
    node.fore = false
    node.far = false
    node.blocked = false
    node.ox = Number.NaN
    node.pic = null
    let next = null
    for (let i = node.rank + 1; i < stacking.length && !next; i++) next = stacking[i].el
    world.insertBefore(el, next)
  }

  function unmount(node) {
    node.el.remove()
    node.el = null
    node.culled = false
  }

  function paint(node, v, opacity) {
    const style = node.el.style
    style.transform = `translate3d(${v[X].toFixed(2)}px,${v[Y].toFixed(2)}px,${v[Z].toFixed(2)}px) rotateX(${v[TX].toFixed(2)}deg) rotateY(${v[TY].toFixed(2)}deg) rotateZ(${v[R].toFixed(3)}deg) scale(${v[S].toFixed(4)})`
    style.opacity = opacity.toFixed(3)
  }

  // Put a node's springs on the page. A card nobody can see gets no element,
  // and one that is only off screen or passed by the camera keeps its element
  // but is taken out of the render tree and left unpainted until it is back.
  function write(node) {
    const v = node.sp.value
    const opacity = clamp(v[O], 0, 1) * node.near
    node.shown = opacity > GONE
    if (v[O] > GONE) lit.add(node)
    else lit.delete(node)
    if (node.isCard) {
      if (node.shown && !node.el) mount(node)
      else if (!lit.has(node) && node.el) unmount(node)
    }
    if (!node.el) return
    const hidden = !node.shown || node.culled
    if (hidden !== node.hidden) {
      node.hidden = hidden
      node.el.style.visibility = hidden ? 'hidden' : ''
      node.el.style.display = hidden ? 'none' : ''
    }
    if (!hidden) paint(node, v, opacity)
  }

  function start(node) {
    busy.add(node)
    if (node.active) return
    node.active = true
    node.el?.classList.add('is-moving')
  }

  function aim(node, pose) {
    const sp = node.sp
    sp.to(X, pose.x)
    sp.to(Y, pose.y)
    sp.to(Z, pose.z)
    sp.to(R, pose.r)
    sp.to(S, pose.s)
    sp.to(O, pose.o)
    start(node)
  }

  function place(node, pose) {
    const sp = node.sp
    sp.set(X, pose.x)
    sp.set(Y, pose.y)
    sp.set(Z, pose.z)
    sp.set(R, pose.r)
    sp.set(S, pose.s)
    sp.set(O, pose.o)
    sp.set(TX, 0)
    sp.set(TY, 0)
    node.pending = null
    node.active = false
    busy.delete(node)
    node.el?.classList.remove('is-moving')
    write(node)
  }

  function flags(node, pose) {
    node.flags = { dim: Boolean(pose.dim), soft: Boolean(pose.soft), focus: Boolean(pose.focus) }
    // The focused card is the one keyboard focus goes to, and an element in
    // the render tree is the only kind that can take it.
    if (node.flags.focus && node.culled) {
      node.culled = false
      write(node)
    }
    if (!node.el) return
    node.el.classList.toggle('is-dim', node.flags.dim)
    node.el.classList.toggle('is-soft', node.flags.soft)
    node.el.classList.toggle('is-focus', node.flags.focus)
  }

  function syncSprings() {
    const s = getSettings()
    for (const node of [...cards.values(), ...labels.values()]) {
      node.sp.stiffness = s.cardStiffness
      node.sp.damping = s.cardDamping
    }
  }
  // Recut every outline when the edge setting changes. Cards built later are
  // cut as they are built.
  function syncEdges() {
    const amount = getSettings().edge
    if (amount === edge) return
    edge = amount
    for (const node of cards.values()) node.el?.style.setProperty('--rough', roughEdge(node.seed, amount))
  }

  syncSprings()
  syncEdges()

  const board = {
    cards,

    lit,

    // How many card elements the page is holding right now.
    get mounted() {
      let n = 0
      for (const node of cards.values()) if (node.el) n++
      return n
    },

    syncSprings,

    syncEdges,

    // Put every card somewhere at once, with no motion.
    jump(poses) {
      for (const [id, pose] of poses) {
        const node = cards.get(id)
        if (!node) continue
        place(node, pose)
        flags(node, pose)
      }
    },

    // Send every card toward a new pose. `order` lists ids in the sequence they
    // should set off; `stagger` is the gap between departures in milliseconds.
    setTargets(poses, { labels: nextLabels = [], order = [], stagger = 0, instant = false } = {}) {
      const rank = new Map(order.map((id, i) => [id, i]))
      for (const [id, pose] of poses) {
        const node = cards.get(id)
        if (!node) continue
        flags(node, pose)
        if (instant) {
          place(node, pose)
          continue
        }
        const index = rank.has(id) ? rank.get(id) : order.length
        const delay = (index * stagger) / 1000
        if (delay > 0) {
          node.pending = pose
          node.delay = delay
          node.order = index
          busy.add(node)
        } else {
          node.pending = null
          aim(node, pose)
          // The first card of a staggered deal leaves at once; it still flicks.
          if (stagger > 0) cue('deal', { x: pose.x, y: pose.y, z: pose.z, index })
        }
      }

      const wanted = new Set()
      for (const label of nextLabels) {
        wanted.add(label.id)
        let node = labels.get(label.id)
        if (!node) {
          node = makeNode(labelElement(doc, label), null)
          world.appendChild(node.el)
          labels.set(label.id, node)
          place(node, { ...label.pose, o: 0 })
          syncSprings()
        }
        if (instant) place(node, label.pose)
        else aim(node, label.pose)
      }
      for (const [id, node] of labels) {
        if (wanted.has(id)) continue
        if (instant) {
          node.sp.set(O, 0)
          write(node)
        } else {
          node.sp.to(O, 0)
          start(node)
        }
      }
    },

    // Current values of a card, for hit maths and dragging.
    pose(id) {
      const node = cards.get(id)
      if (!node) return null
      const v = node.sp.value
      return { x: v[X], y: v[Y], z: v[Z], r: v[R], s: v[S], o: v[O] }
    },

    // Dragging: the card follows the hand exactly, so position is set, not sprung.
    carry(id, x, y) {
      const node = cards.get(id)
      if (!node) return
      node.pending = null
      node.sp.set(X, x)
      node.sp.set(Y, y)
      start(node)
    },

    // Picked up: comes toward you and grows a touch. Put down: `rest` is the
    // pose it should settle into.
    lift(id, { z, s }) {
      const node = cards.get(id)
      if (!node) return
      node.sp.to(Z, z)
      node.sp.to(S, s)
      node.el?.classList.add('is-held')
      start(node)
    },

    drop(id, rest) {
      const node = cards.get(id)
      if (!node) return
      node.el?.classList.remove('is-held')
      node.sp.to(TX, 0)
      node.sp.to(TY, 0)
      aim(node, rest)
    },

    // Lean with the movement while held, in degrees.
    lean(id, tx, ty) {
      const node = cards.get(id)
      if (!node) return
      node.sp.to(TX, tx)
      node.sp.to(TY, ty)
      start(node)
    },

    // Depth as the camera sees it right now. Called every frame the camera or a
    // card moves. `distanceTo(z)` is how far a depth is from the eye, and
    // `focal` is the distance to what the camera is looking at.
    //
    // Cards near the focal distance are sharp with a full shadow; farther ones
    // take on haze and blur in steps; anything about to hit the eye fades out
    // and stops taking clicks, so it never blocks the view.
    //
    // Only nodes on the board are visited. Of those, a card the camera cannot
    // show (passed, or well off screen) gets no depth or window work.
    look(distanceTo, focal, view) {
      const portal = getSettings().portal
      const update = (node) => {
        const distance = distanceTo(node.sp.value[Z])
        const near = nearOf(distance)
        if (near !== node.near) {
          node.near = near
          write(node)
        }
        if (!node.el) return
        const blocked = near < 0.35
        if (blocked !== node.blocked) {
          node.blocked = blocked
          node.el.style.pointerEvents = blocked ? 'none' : ''
        }
        if (!node.isCard || !node.shown) return
        const v = node.sp.value
        // Looking into the window. The back wall is further away than the
        // opening, so it sits closer to where the eye is pointed (the middle
        // of the screen) than the opening does, and it swings with the lean.
        // Held inside the opening so the work is never hidden by a wall.
        if (view) {
          const at = view.project(v[X], v[Y], v[Z])
          const size = Math.max(0.05, at.scale * v[S])
          const culled = !node.flags.focus && farOffscreen(at, size, view)
          if (culled !== node.culled) {
            node.culled = culled
            write(node)
          }
          if (culled) return
          const reachX = portal * PIC.w * 0.46
          const reachY = portal * PIC.h * 0.46
          const swing = portal * 9
          const ox = Math.round(clamp(((view.cx - at.x) / size) * portal - view.ry * swing, -reachX, reachX) * 2) / 2
          const oy = Math.round(clamp(((view.cy - at.y) / size) * portal + view.rx * swing, -reachY, reachY) * 2) / 2
          if (ox !== node.ox || oy !== node.oy) {
            node.ox = ox
            node.oy = oy
            // Only the window's vanishing point moves: one property on one
            // element, so the browser shifts the planes and restyles nothing.
            const lens = Math.max(portal, 0.01)
            node.pic ??= node.el.querySelector('.card-pic')
            node.pic.style.perspectiveOrigin = `calc(50% + ${ox / lens}px) calc(50% + ${oy / lens}px)`
          }
        }
        const beyond = beyondOf(distance, focal)
        const lift = liftOf(beyond)
        if (lift !== node.lift) {
          node.lift = lift
          node.el.dataset.lift = String(lift)
        }
        const far = isFar(node.far, lift)
        if (far !== node.far) {
          node.far = far
          node.el.classList.toggle('is-far', far)
        }
        const fore = isFore(beyond)
        if (fore !== node.fore) {
          node.fore = fore
          node.el.classList.toggle('is-fore', fore)
        }
      }
      for (const node of lit) update(node)
    },

    step(dt) {
      let any = false
      for (const node of busy) {
        if (node.pending) {
          node.delay -= dt
          if (node.delay <= 0) {
            const pose = node.pending
            aim(node, pose)
            node.pending = null
            if (node.isCard) cue('deal', { x: pose.x, y: pose.y, z: pose.z, index: node.order || 0 })
          }
          any = true
        }
        if (node.active) {
          const moving = node.sp.step(dt)
          write(node)
          if (moving) {
            any = true
          } else {
            node.active = false
            node.el?.classList.remove('is-moving')
          }
        }
        if (!node.pending && !node.active) busy.delete(node)
      }
      return any
    },
  }

  return board
}
