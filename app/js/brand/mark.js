// The name in the top-left corner, drawn as a sheet: the name swept through
// space as a film-coloured sheet that arcs up and back over it, breathing
// slowly. Chosen in /logo-lab/ (Ikram's settings, 2026-11-19). The h1 keeps
// the real text for screen readers and as the fallback if anything here fails.
import { render, turnInSpace, DEFAULTS } from './streak.js'

export const MARK = {
  ...DEFAULTS,
  // Ikram's settings from the lab, 2026-11-19: the breathing sheet straight up,
  // in the reference stripe colours as a blended film, plain letters (HAND 0)
  mode: 'sheet', bands: 'off', gaps: 'filled', face: 'ink', end: 'none', shape: 'arch', palette: 'film', motion: 'breathe',
  cut: 0.735, angle: -90, twist: 0, sheen: 0.35, density: 0.35, glow: 0, slant: -0.03,
  reach: 1.21, length: 1.9, bend: -3, spread: -0.6, fade: 1, weight: 450, hand: 0,
  // turned in space so it doesn't read as a flat face
  turn: 14, tip: -16, depth: 12,
  caps: 'off', // capitals tried and dropped (Ikram, 2026-11-18)
}

const FONT_PX = 19
const NAME_TOP = 5 // where the letters sit inside the header, as the plain h1 did

// Draws the mark over `host`, whose own text is the plain name underneath (kept
// for screen readers and as the fallback if anything here fails). `fontPx` is
// the letters' size in CSS pixels, `nameTop` where they sit inside `host`.
// Stops by itself once `host` leaves the page (the opening screen does).
async function mount(host, { fontPx = FONT_PX, nameTop = NAME_TOP, follow = true, fadeIn = false } = {}) {
  if (!host) return
  const dpr = Math.min(3, window.devicePixelRatio || 1)
  const px = Math.round(fontPx * dpr)
  const c = document.createElement('canvas')
  c.className = 'brand-mark'
  c.setAttribute('aria-hidden', 'true')

  let box
  let extra = { turn: 0, tip: 0 }
  // the canvas changes size as the sheet breathes, so it is re-pinned to the
  // letters every frame
  const draw = async (phase) => {
    box = await render(c, MARK, px, phase)
    c.style.width = c.width / dpr + 'px'
    c.style.left = -box.ox / dpr + 'px'
    c.style.top = nameTop - box.oy / dpr + 'px'
    turnInSpace(c, box, MARK, dpr, fontPx, extra)
  }
  await draw(0)
  if (!host.isConnected) return
  // On the opening screen the name eases in once its first frame is drawn,
  // instead of appearing all at once.
  if (fadeIn) {
    c.style.opacity = '0'
    c.style.transition = 'opacity 0.7s ease'
  }
  host.appendChild(c)
  host.classList.add('has-mark')
  if (fadeIn) requestAnimationFrame(() => requestAnimationFrame(() => { c.style.opacity = '1' }))

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

  // a few degrees more as the pointer moves, like the room on the board
  let want = { turn: 0, tip: 0 }
  const onMove = (e) => {
    want = { turn: (e.clientX / innerWidth - 0.5) * 16, tip: -(e.clientY / innerHeight - 0.5) * 10 }
  }
  if (follow) addEventListener('pointermove', onMove, { passive: true })

  const moving = MARK.motion !== 'still'
  const t0 = performance.now()
  let last = 0, busy = false
  const tick = async (now) => {
    if (!host.isConnected) {
      removeEventListener('pointermove', onMove)
      return
    }
    requestAnimationFrame(tick)
    extra = { turn: extra.turn + (want.turn - extra.turn) * 0.08, tip: extra.tip + (want.tip - extra.tip) * 0.08 }
    if (moving && !document.hidden && now - last > 33 && !busy) {
      // the breath is slow, so 30 redraws a second is plenty
      busy = true
      last = now
      await draw((now - t0) / 1000)
      busy = false
    } else if (box) {
      turnInSpace(c, box, MARK, dpr, fontPx, extra)
    }
  }
  requestAnimationFrame(tick)
}

// The corner, and the opening screen while it is up (larger, same mark).
mount(document.querySelector('.brand')).catch(() => {})
mount(document.querySelector('#loader .ld-name'), { fontPx: 34, nameTop: 9, fadeIn: true }).catch(() => {})
