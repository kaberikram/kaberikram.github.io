// Boot order: settings, content, camera, board, director, input, tune panel.

import { bootSettings, getSettings } from './settings.js'
import { loadContent } from './content.js'
import { createBar } from './bar/bar.js'
import { createEngine } from './board/engine.js'
import { initTune } from './dev/tune.js'
import { createSound } from './sound/sound.js'
import { loadChat } from './chat/chat.js'
import { warmCovers, liftLoader } from './loader.js'

bootSettings()

// The chat is small text; fetched alongside the content. If it fails, the bar
// still works as before, for the board only.
const chatLoading = loadChat().catch((error) => {
  console.warn('chat: not available', error)
  return null
})

const stage = document.getElementById('stage')
const world = document.getElementById('world')

let ready = false
let director = null

try {
  const content = await loadContent()
  // The pictures load while the board is built, so every card arrives with
  // its window already lit.
  const covers = warmCovers(content.works)

  const { camera, board, director: made, ticker } = createEngine({ content, stage, world, field: document.getElementById('field') })
  director = made

  createBar({ content, director, mount: document.getElementById('bar'), chat: await chatLoading })

  const sound = createSound({ camera, director, button: document.getElementById('sound') })
  ticker.add(() => sound.update())

  initTune({
    views: [
      ['Messy', () => director.setLayout('scatter')],
      ['Grid', () => director.setLayout('grid')],
      ['Timeline', () => director.setLayout('timeline')],
      ['Stack', () => director.setLayout('stack')],
      ['Home', () => director.home()],
    ],
  })

  await covers
  // The cards deal out as the opening screen fades, so the two read as one move.
  await liftLoader()
  director.deal()
  ready = true

  window.__progress = {
    getSettings,
    director,
    board,
    camera,
    ticker,
    sound,
    get ready() {
      return ready
    },
  }
} catch (error) {
  console.error(error)
  document.documentElement.classList.add('failed')
  liftLoader()
}
