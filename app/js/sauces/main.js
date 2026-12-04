// /sauces/: the work board's engine with bookmarks for content.
// Boot order as on the board (app/js/main.js): settings, content, camera,
// board, director, input, the bar, tune panel.

import { bootSettings, getSettings } from '../settings.js'
import { createEngine } from '../board/engine.js'
import { initTune } from '../dev/tune.js'
import { createSound } from '../sound/sound.js'
import { adaptX, combine, createIndex, homeSample } from './find.js'
import { createSaucesBar } from './bar.js'

// Every place things are saved from. Each one is a file and an adapter that
// turns it into cards (see find.js). More can be added here later.
const SOURCES = [
  { url: new URL('../../content/sauces/x.json', import.meta.url), adapt: adaptX },
]

async function loadSauces() {
  const loaded = await Promise.all(SOURCES.map(async (source) => {
    const response = await fetch(source.url)
    if (!response.ok) throw new Error(`Could not load ${source.url} (${response.status})`)
    return source.adapt(await response.json())
  }))
  const { kinds, works } = combine(loaded)
  const index = createIndex(works, kinds)
  return {
    kinds,
    works,
    index,
    home: homeSample(works, kinds),
    search: (query) => index.search(query),
    byId: new Map(works.map((work) => [work.id, work])),
    kindById: new Map(kinds.map((kind) => [kind.id, kind])),
  }
}

bootSettings()

const stage = document.getElementById('stage')
const world = document.getElementById('world')

let ready = false
let director = null

try {
  const content = await loadSauces()
  document.getElementById('count').textContent = `${content.works.length} bookmarks`

  const { camera, board, director: made, ticker } = createEngine({ content, stage, world, field: document.getElementById('field') })
  director = made

  createSaucesBar({ content, director, mount: document.getElementById('bar') })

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
}
