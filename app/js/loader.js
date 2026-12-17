// The opening screen. index.html, the board, draws it before any script runs
// (#loader); this fills its line as the pictures arrive and lifts it once the
// board is ready, so the first cards are seen with their pictures and their
// walls, never as grey boxes that fill in later.

import { imgUrl } from './content.js'

const loader = () => document.getElementById('loader')

function setProgress(share) {
  const el = loader()
  if (el) el.style.setProperty('--got', String(Math.max(0, Math.min(1, share))))
}

// Fetches and decodes every local cover, so each card's back wall and its
// streaked walls paint on the first frame they are seen. A slow or missing
// picture never holds the board back for long: after `wait` ms it goes on, and
// the rest arrive as they come.
export async function warmCovers(works, { wait = 6000 } = {}) {
  const names = [...new Set(works.map((work) => work.cover).filter((name) => name && !/^https?:/.test(name)))]
  if (!names.length) return
  let done = 0
  const one = (name) => new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    const finish = () => {
      done += 1
      setProgress(done / names.length)
      resolve()
    }
    img.onload = () => (img.decode ? img.decode().catch(() => {}).then(finish) : finish())
    img.onerror = finish
    img.src = imgUrl(name)
  })
  await Promise.race([
    Promise.all(names.map(one)),
    new Promise((resolve) => setTimeout(resolve, wait)),
  ])
}

// Lifts the opening screen: the line finishes, then the screen fades into the
// board. On a fast or cached load it still stays long enough to be seen
// whole, so it never flashes.
const SHORTEST = 1100 // ms from the start of the page
const FILLED = 280 // ms for the line to finish before the fade

export async function liftLoader() {
  const el = loader()
  if (!el || el.dataset.state === 'out') return
  setProgress(1)
  const wait = Math.max(FILLED, SHORTEST - performance.now())
  await new Promise((resolve) => setTimeout(resolve, wait))
  if (el.dataset.state === 'out') return
  el.dataset.state = 'out'
  document.documentElement.classList.add('is-loaded')
  const gone = () => el.remove()
  el.addEventListener('transitionend', gone, { once: true })
  setTimeout(gone, 1400)
}
