// End-to-end check of the board in a real browser.
//
//   python3 -m http.server 8123      (from the repo root, in another terminal)
//   node tests/browser.mjs
//
// Needs Playwright with Chromium installed. It is not part of `npm test`, which
// stays dependency-free. Set BASE to test another address.

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const BASE = process.env.BASE || 'http://localhost:8123/progress/'
const SAUCES = process.env.SAUCES || new URL('../sauces/', BASE).href
const failures = []
let checks = 0

function check(condition, message) {
  checks++
  if (!condition) failures.push(message)
  console.log(`${condition ? '  ok  ' : '  FAIL'} ${message}`)
}

const state = (page) => page.evaluate(() => window.__progress.director.getState())
const hash = (page) => page.evaluate(() => location.hash)
// A point on open board: at least `clear` px from every card and outside the
// UI, so a press there grabs the board (phones snap touches to nearby buttons).
const openSpot = (page, { clear = 48, minY = 80, maxY = Infinity } = {}) => page.evaluate(({ clear, minY, maxY }) => {
  const rects = [...document.querySelectorAll('.card, .ui, #bar')].map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height)
  let best = null
  for (let y = minY; y < Math.min(innerHeight - 40, maxY); y += 10) {
    for (let x = 40; x < innerWidth - 40; x += 10) {
      const gap = Math.min(...rects.map((r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))))
      if (gap >= clear && document.elementFromPoint(x, y)?.id === 'stage' && (!best || gap > best.gap)) best = { x, y, gap }
    }
  }
  return best
}, { clear, minY, maxY })
const settled = (page) => page.waitForFunction(() => !window.__progress.ticker.running, null, { timeout: 8000 })

async function open(browser, options = {}, suffix = '', url = BASE) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  // Time every animation frame callback, to check the script cost of motion.
  await page.addInitScript(() => {
    window.__frameCosts = []
    const raf = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = (fn) => raf((t) => {
      const start = performance.now()
      fn(t)
      window.__frameCosts.push(performance.now() - start)
    })
  })
  await page.goto(`${url}?fresh${suffix}`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__progress && window.__progress.ready, null, { timeout: 15000 })
  return { context, page, errors }
}


// Every suggestion chip must sit inside the bar, clear of its rounded edge.
async function chipsInside(page, label) {
  const bad = await page.evaluate(() => {
    const bar = document.querySelector('#bar').getBoundingClientRect()
    return [...document.querySelectorAll('.chip')]
      .filter((chip) => chip.offsetParent !== null)
      .map((chip) => ({ text: chip.textContent, box: chip.getBoundingClientRect() }))
      .filter(({ box }) => box.left < bar.left + 12 || box.right > bar.right - 12 || box.bottom > bar.bottom - 12)
      .map(({ text }) => text)
  })
  check(bad.length === 0, `${label}: no suggestion runs past the bar edge${bad.length ? ` (${bad.join(', ')})` : ''}`)
}

async function centreOf(page, id) {
  return page.evaluate((cardId) => {
    const r = document.querySelector(`.card[data-id="${cardId}"]`).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }
  }, id)
}

const browser = await chromium.launch()

// ---- desktop ------------------------------------------------------------------
{
  console.log('\nDesktop')
  const { context, page, errors } = await open(browser)
  await settled(page)

  let s = await state(page)
  check(s.results.length === 19 && !s.focus, 'home shows all 19 works, none focused')
  check(await page.evaluate(() => document.querySelectorAll('.card').length) === 19, '19 cards on the board')
  check(await hash(page) === '', 'home has an empty hash')

  const visible = await page.evaluate(() => [...document.querySelectorAll('.card')].filter((el) => {
    const r = el.getBoundingClientRect()
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
  }).length)
  check(visible === 19, `every card is fully on screen at home (${visible}/19)`)

  const framesBefore = await page.evaluate(() => window.__progress.ticker.frames)
  await page.waitForTimeout(1200)
  const framesAfter = await page.evaluate(() => window.__progress.ticker.frames)
  check(framesAfter === framesBefore, 'no animation frames are requested while idle')

  // Click a card: camera flies to it, URL gains a Back step.
  const historyAtHome = await page.evaluate(() => history.length)
  const target = await centreOf(page, 'IH0306')
  await page.evaluate(() => { window.__frameCosts.length = 0 })
  await page.mouse.click(target.x, target.y)
  await settled(page)
  s = await state(page)
  check(s.focus === 'IH0306', 'clicking a card focuses it')
  check(await hash(page) === '#w=IH0306', 'the focused card is in the URL')
  check(await page.evaluate(() => history.length) === historyAtHome + 1, 'focusing adds one Back step')
  // The board leans toward the pointer, so measure with the pointer in the middle.
  await page.mouse.move(720, 450)
  await settled(page)
  const focused = await centreOf(page, 'IH0306')
  check(Math.abs(focused.x - 720) < 4, 'the focused card is centred horizontally')
  check(focused.w > 400 && focused.w < 700, `the focused card is large (${Math.round(focused.w)}px wide)`)
  check(await page.evaluate(() => document.querySelector('.card[data-id="IH0306"]').classList.contains('is-focus')), 'it is marked as focused')
  check(await page.evaluate(() => [...document.querySelectorAll('.label')].every((el) => el.style.visibility === 'hidden')), 'labels step out while a card is focused')

  const costs = await page.evaluate(() => window.__frameCosts)
  const worst = Math.max(...costs)
  const average = costs.reduce((a, b) => a + b, 0) / costs.length
  console.log(`        flight: ${costs.length} frames, script ${average.toFixed(2)} ms average, ${worst.toFixed(2)} ms worst`)
  check(average < 8, 'average script time per frame during a flight is under 8 ms')

  // Arrow keys step to a neighbour without piling up history.
  await page.keyboard.press('ArrowRight')
  await settled(page)
  s = await state(page)
  check(s.focus && s.focus !== 'IH0306', `arrow key moves focus to a neighbour (${s.focus})`)
  check(await page.evaluate(() => history.length) === historyAtHome + 1, 'stepping between cards does not add Back steps')
  const stepped = s.focus

  // Esc steps out. Number keys rearrange. Back undoes each in turn.
  await page.keyboard.press('Escape')
  await settled(page)
  check(!(await state(page)).focus && await hash(page) === '', 'Esc leaves the focused card')

  await page.keyboard.press('2')
  await settled(page)
  check((await state(page)).command.layout === 'grid' && await hash(page) === '#l=grid', 'key 2 arranges as a grid')

  await page.keyboard.press('3')
  await settled(page)
  check((await state(page)).command.layout === 'timeline', 'key 3 arranges as a timeline')
  check(await page.evaluate(() => [...document.querySelectorAll('.label')].filter((el) => el.style.visibility !== 'hidden').map((el) => el.textContent).join(',')) === '2019,2024,2025,2026,undated', 'the timeline is labelled by year, with undated last')

  await page.keyboard.press('4')
  await settled(page)
  check((await state(page)).command.layout === 'stack', 'key 4 gathers a stack')

  await page.goBack()
  await settled(page)
  check((await state(page)).command.layout === 'timeline', 'Back returns to the timeline')
  await page.goBack()
  await page.goBack()
  await settled(page)
  check(await hash(page) === '' && (await state(page)).command.layout === 'scatter', 'Back twice more returns home')
  await page.goBack()
  await settled(page)
  check((await state(page)).focus === stepped, 'Back again restores the focused card')
  await page.keyboard.press('Home')
  await settled(page)

  // Drag the board. Once the drag starts, the spot grabbed stays under the
  // pointer exactly, lean and all.
  await page.mouse.move(700, 120)
  await page.mouse.down()
  await page.mouse.move(680, 120, { steps: 2 })
  const grip = await page.evaluate(() => {
    const c = window.__progress.camera
    return c.screenToWorld(680, 120, c.pivot)
  })
  await page.mouse.move(600, 160, { steps: 6 })
  await page.mouse.move(500, 120, { steps: 6 })
  await page.waitForTimeout(150)
  const under = await page.evaluate((g) => {
    const c = window.__progress.camera
    return c.worldToScreen(g.x, g.y, c.pivot)
  }, grip)
  check(Math.hypot(under.x - 500, under.y - 120) < 1.5, `dragging empty space keeps the grabbed spot under the pointer (${under.x.toFixed(1)}, ${under.y.toFixed(1)})`)
  const stoppedAt = await page.evaluate(() => window.__progress.camera.x)
  await page.mouse.up()
  await settled(page)
  check(Math.abs((await page.evaluate(() => window.__progress.camera.x)) - stoppedAt) < 0.01, 'a drag that stopped before letting go does not glide')

  // Throw it: let go mid-move and it carries on, then stops. Sent from inside
  // the page, one move per frame, the way a real pointer arrives.
  const thrownAt = await page.evaluate(() => window.__progress.camera.x)
  await page.evaluate(async () => {
    const stage = document.getElementById('stage')
    const frame = () => new Promise(requestAnimationFrame)
    const send = (type, x) => stage.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: 120, bubbles: true }))
    send('pointerdown', 700)
    for (let x = 680; x >= 440; x -= 20) {
      await frame()
      send('pointermove', x)
    }
    send('pointerup', 440)
  })
  check(await page.evaluate(() => window.__progress.camera.gliding), 'letting go mid-move throws the board')
  await page.waitForTimeout(120)
  // Catch it: a press on the moving board stops it, and is not a click.
  await page.mouse.down()
  const caughtAt = await page.evaluate(() => window.__progress.camera.x)
  // The hand went left, so the camera keeps moving right.
  check(caughtAt > thrownAt, 'the throw carries on the way the hand was going')
  await page.waitForTimeout(100)
  check(await page.evaluate(() => !window.__progress.camera.gliding), 'pressing on a gliding board stops it')
  await page.mouse.up()
  await page.waitForTimeout(100)
  check(!(await state(page)).focus, 'catching the board does not open a card')
  await page.keyboard.press('Home')
  await settled(page)

  // Pick up a card and put it down somewhere else.
  await page.keyboard.press('Home')
  await settled(page)
  const card = await centreOf(page, 'IH0101')
  await page.mouse.move(card.x, card.y)
  await page.mouse.down()
  await page.mouse.move(card.x + 60, card.y + 30, { steps: 5 })
  check(await page.evaluate(() => document.querySelector('.card[data-id="IH0101"]').classList.contains('is-held')), 'a dragged card is picked up')
  await page.mouse.move(card.x + 160, card.y + 90, { steps: 8 })
  await page.waitForTimeout(400)
  const held = await centreOf(page, 'IH0101')
  check(Math.abs(held.x - (card.x + 160)) < 8 && Math.abs(held.y - (card.y + 90)) < 8, 'the held card stays under the pointer')
  await page.mouse.up()
  await settled(page)
  const dropped = await centreOf(page, 'IH0101')
  check(Math.abs(dropped.x - (card.x + 160)) < 30 && Math.abs(dropped.y - (card.y + 90)) < 30, 'it settles where it was dropped')
  check(!(await state(page)).focus, 'dragging a card does not focus it')
  check(await page.evaluate(() => !document.querySelector('.card.is-held')), 'nothing is left held')

  // Scrolling travels in depth.
  await page.keyboard.press('Home')
  await settled(page)
  const depthBefore = await page.evaluate(() => window.__progress.camera.z)
  await page.mouse.move(720, 450)
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -200)
  await settled(page)
  const depthAfter = await page.evaluate(() => window.__progress.camera.z)
  check(depthAfter > depthBefore + 400, `scrolling moves the camera forward through the space (${Math.round(depthAfter - depthBefore)} units)`)
  const passed = await page.evaluate(() => [...document.querySelectorAll('.card')].filter((el) => el.style.visibility === 'hidden' || el.style.pointerEvents === 'none').length)
  check(passed > 0, `cards the camera has passed are hidden and take no clicks (${passed})`)
  await page.keyboard.press('Home')
  await settled(page)
  check(await page.evaluate(() => [...document.querySelectorAll('.card')].every((el) => el.style.visibility !== 'hidden' && el.style.pointerEvents !== 'none')), 'home brings every card back')

  // The camera goes to the work: a far card is reached by travelling, not fetched.
  const far = await page.evaluate(() => {
    const p = window.__progress
    const el = document.querySelector('.card[data-id="IH0307"]')
    const depth = (node) => new DOMMatrix(node.style.transform).m43
    const before = { cam: p.camera.z, card: depth(el) }
    p.director.focus('IH0307')
    return before
  })
  await settled(page)
  const farAfter = await page.evaluate(() => ({ cam: window.__progress.camera.z, card: new DOMMatrix(document.querySelector('.card[data-id="IH0307"]').style.transform).m43 }))
  check(farAfter.cam - far.cam > 900, `focusing the farthest card flies the camera deep (${Math.round(farAfter.cam - far.cam)} units)`)
  check(Math.abs(farAfter.card - far.card) < 100, `while the card itself barely moves (${Math.round(farAfter.card - far.card)} units)`)
  check(await page.evaluate(() => document.querySelectorAll('.card.is-fore').length) > 0, 'cards in front of it go out of focus')
  await page.keyboard.press('Home')
  await settled(page)

  // Links.
  await page.evaluate(() => { location.hash = '#k=ar' })
  await settled(page)
  s = await state(page)
  check(s.results.join() === 'IH0103,IH0101,IH0102', 'a link can open a filtered view')
  check(await page.evaluate(() => document.querySelectorAll('.card.is-dim').length) === 16, 'the other 16 cards sink back')

  await page.mouse.click(40, 500)
  await page.keyboard.press('Enter')
  await settled(page)
  check((await state(page)).focus === 'IH0103', 'Enter focuses the first result')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await settled(page)
  check(await hash(page) === '', 'Esc twice steps out of the card, then out of the filter')

  await page.evaluate(() => { location.hash = '#k=nothing&w=nope&l=sideways' })
  await settled(page)
  s = await state(page)
  check(s.results.length === 19 && !s.focus, 'a nonsense link falls back to the whole board')

  check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(' | ') || 'none'})`)
  await context.close()
}

// ---- the bar ---------------------------------------------------------------------
{
  console.log('\nThe bar')
  // nomodel: answers by shared words only, so the run never waits on a download.
  const { context, page, errors } = await open(browser, {}, '&nomodel')
  await settled(page)
  const mode = () => page.getAttribute('#bar', 'data-mode')
  check(await mode() === 'idle', 'the bar starts as a pill with suggestions')
  await chipsInside(page, 'idle')
  await page.click('#b-input')
  await page.waitForTimeout(700)
  await chipsInside(page, 'focused')
  await page.keyboard.press('Escape')

  const before = await page.evaluate(() => history.length)
  await page.keyboard.press('/')
  check(await page.evaluate(() => document.activeElement.id) === 'b-input', '"/" focuses the bar')
  await page.keyboard.type('show me your proudest', { delay: 20 })
  await page.waitForTimeout(500)
  check(await mode() === 'typing', 'typing opens the plan line')
  check((await page.textContent('#b-plan')) === 'Showing my proudest work, top 5', 'the plan says what will happen')
  check(await page.evaluate(() => [...document.querySelectorAll('.mirror u')].map((u) => u.textContent).join()) === 'proudest', 'understood words are underlined')
  await settled(page)
  check((await state(page)).results.length === 5 && await hash(page) === '', 'the board previews live, without touching the URL')
  await page.keyboard.type(' pieces')
  check(await page.evaluate(() => document.activeElement.id) === 'b-input', 'the preview does not steal keyboard focus')
  await page.keyboard.press('Enter')
  await settled(page)
  const s = await state(page)
  check(await mode() === 'detail' && s.focus === 'IH0204', 'Enter flies to the proudest work and opens its detail')
  check((await page.textContent('.d-title')) === 'Reality to bend', 'the detail names it')
  check((await page.textContent('.d-count')) === '1 of 5', 'with its place among the five')
  check(await hash(page) === '#s=proud&n=5&w=IH0204', 'and the view has a link')
  check(await page.evaluate(() => history.length) === before + 1, 'committing adds one Back step')
  check(!(await page.$('.d-summary')) && !(await page.textContent('.d-facts')).includes('TBC'), 'missing facts are hidden, not shown as placeholders')

  await page.click('[data-act="next"]')
  await settled(page)
  check((await state(page)).focus === 'IH0203', 'next steps to the second work')

  await page.keyboard.press('Escape')
  await settled(page)
  check(await mode() === 'answer' && !(await state(page)).focus, 'Esc closes the detail and leaves the answer')
  check((await page.textContent('.sentence')).startsWith("Here's my proudest work of any kind, shown as a board"), 'the answer reads as a sentence')

  await page.click('.slot[data-slot="kind"]')
  await page.click('.opt[data-value="ar"]')
  await settled(page)
  const ar = await state(page)
  check(ar.command.kind === 'ar' && ar.results.join() === 'IH0103,IH0101,IH0102', 'changing a blank changes the board')
  await page.click('.slot[data-slot="sort"]')
  await page.click('.opt[data-value="recent"]')
  await settled(page)
  check((await state(page)).results.join() === 'IH0103,IH0102,IH0101', 'and so does the next blank (same year ties go to the prouder; undated last)')

  // Things the bar must never do: dead-end.
  await page.keyboard.press('/')
  await page.keyboard.type('xyzzy', { delay: 10 })
  await page.keyboard.press('Enter')
  const replied = () => page.waitForFunction(() => document.querySelector('#bar').dataset.mode === 'talk' && !document.querySelector('#b-talk .dots'), null, { timeout: 8000 })
  await replied()
  const lastReply = () => page.evaluate(() => [...document.querySelectorAll('#b-talk .reply')].pop().textContent)
  check((await lastReply()).includes("haven't written an answer") || (await lastReply()).includes('not in my head'), 'something it has no answer for gets a kind reply, not an error')
  check(await page.$$eval('.chip', (list) => list.filter((c) => c.offsetParent).length) === 3, 'with things to ask instead')

  await page.keyboard.press('/')
  await page.keyboard.type('who are you?', { delay: 10 })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /^I'm Ikram Hakim/.test([...document.querySelectorAll('#b-talk .reply')].pop().textContent), null, { timeout: 8000 })
  check(await mode() === 'talk', '"who are you?" is answered in conversation')
  check(await page.$$eval('#b-talk .ex', (l) => l.length) === 2, 'the exchange before stays, faded')
  check(await page.evaluate(() => document.activeElement.id) === 'b-input', 'the bar stays ready for a reply')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check(await mode() !== 'talk', 'Esc ends the conversation')

  await page.keyboard.press('/')
  await page.keyboard.type('how do I reach you', { delay: 10 })
  await page.keyboard.press('Enter')
  await replied()
  check((await page.getAttribute('#b-talk .reply a', 'href')) === 'mailto:ikramandhakim@gmail.com', 'contact leads with email')

  await page.click('.talk-close')
  await page.keyboard.type('tell me about dreampop', { delay: 5 })
  await page.keyboard.press('Enter')
  await replied()
  await settled(page)
  check((await state(page)).focus === 'IH0201' && (await lastReply()).startsWith('Dreampop'), 'an answer can move the board too')
  await page.click('.talk-close')
  await page.waitForTimeout(300)
  check(await mode() === 'detail', 'closing the conversation shows the work it pointed at')
  await page.keyboard.press('Escape')

  // Abandoning a half-typed ask puts the board back.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Home')
  await settled(page)
  await page.keyboard.press('/')
  await page.keyboard.type('timeline', { delay: 10 })
  await page.waitForTimeout(400)
  await settled(page)
  check((await state(page)).command.layout === 'timeline', 'a half-typed ask previews')
  await page.keyboard.press('Escape')
  await settled(page)
  check((await state(page)).command.layout === 'scatter' && await mode() === 'idle', 'Esc abandons it and the board returns')

  check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(' | ') || 'none'})`)
  await context.close()
}

// ---- sound -------------------------------------------------------------------------
{
  console.log('\nSound')
  // ?nomodel: the chat's sentence model is a 23 MB download. Waiting on it
  // would make the Enter and rearrange checks depend on the network.
  const { context, page, errors } = await open(browser, {}, '&nomodel')
  await settled(page)
  const sound = () => page.evaluate(() => ({ state: window.__progress.sound.state, on: window.__progress.sound.on, played: [...window.__progress.sound.played] }))
  let s = await sound()
  check(s.state === 'locked' && s.played.length === 0, 'nothing plays, and no audio starts, before the first tap or key')
  check(await page.getAttribute('#sound', 'aria-pressed') === 'true', 'the speaker button is there from the start, on')

  const target = await centreOf(page, 'IH0306')
  await page.mouse.click(target.x, target.y)
  await page.waitForTimeout(400)
  s = await sound()
  check(s.state !== 'locked', 'the first click wakes the sound')
  check(s.played.filter((n) => n === 'focus').length === 1, 'focusing a card plays one focus sound')
  check(s.played.includes('flight'), 'the flight to it plays the whoosh')
  await settled(page)
  await page.waitForTimeout(600)
  check(await page.evaluate(() => window.__progress.sound.played.length) >= 2, 'sounds are logged as they play')

  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check((await sound()).played.includes('close'), 'stepping out plays the close sound')

  await page.keyboard.press('/')
  await page.keyboard.type('proudest', { delay: 30 })
  await page.waitForTimeout(300)
  s = await sound()
  check(s.played.filter((n) => n === 'type').length >= 6, 'typing ticks')
  check(s.played.includes('understood'), 'an understood word glints')
  await page.keyboard.press('Enter')
  // The chat answers after a short pause, and confirms when it does.
  await page.waitForFunction(() => window.__progress.sound.played.includes('confirm'), null, { timeout: 5000 }).catch(() => {})
  check((await sound()).played.includes('confirm'), 'Enter confirms')
  await settled(page)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Home')
  await settled(page)
  // The answer leaves the field in the bar, where '2' would be typed, not a shortcut.
  await page.evaluate(() => document.activeElement.blur())

  // Count the cues themselves: the sound engine drops small repeated sounds
  // when it is busy, which a slow runner makes it.
  await page.evaluate(() => {
    window.__deals = 0
    addEventListener('cue', (e) => { if (e.detail.name === 'deal') window.__deals++ })
  })
  await page.keyboard.press('2')
  await settled(page)
  const dealt = await page.evaluate(() => window.__deals)
  check(dealt === 19, `rearranging flicks each card once as it sets off (${dealt})`)

  await page.click('#sound')
  s = await sound()
  check(!s.on && await page.getAttribute('#sound', 'aria-pressed') === 'false', 'the speaker button turns sound off')
  const count = s.played.length
  await page.keyboard.press('1')
  await settled(page)
  await page.mouse.click(target.x, target.y)
  await settled(page)
  check((await sound()).played.length === count, 'nothing plays while sound is off')
  await page.reload({ waitUntil: 'load' })
  await page.waitForFunction(() => window.__progress && window.__progress.ready, null, { polling: 100 })
  check(!(await sound()).on, 'off is remembered after a reload')
  await page.click('#sound')
  await settled(page)

  const idle = await page.evaluate(() => window.__progress.ticker.frames)
  await page.waitForTimeout(1200)
  check(await page.evaluate(() => window.__progress.ticker.frames) - idle <= 1, 'sound adds no animation frames while idle')
  check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(' | ') || 'none'})`)
  await context.close()
}

// ---- deep link on first load ---------------------------------------------------
{
  console.log('\nOpening straight on a card')
  const { context, page, errors } = await open(browser, {}, '#w=IH0204')
  await settled(page)
  const s = await state(page)
  check(s.focus === 'IH0204', 'the linked card is focused on arrival')
  const c = await centreOf(page, 'IH0204')
  check(Math.abs(c.x - 720) < 4 && c.w > 400, 'and framed large in the centre')
  check(errors.length === 0, 'no page errors')
  await context.close()
}

// ---- reduced motion ------------------------------------------------------------
{
  console.log('\nReduced motion')
  const { context, page, errors } = await open(browser, { reducedMotion: 'reduce' })
  const frames = await page.evaluate(() => window.__progress.ticker.frames)
  check(frames <= 2, `the board is placed without a deal animation (${frames} frames)`)
  const target = await centreOf(page, 'IH0306')
  await page.mouse.click(target.x, target.y)
  await page.waitForTimeout(100)
  const c = await centreOf(page, 'IH0306')
  check((await state(page)).focus === 'IH0306' && c.w > 400, 'focusing cuts straight to the card')
  check(errors.length === 0, 'no page errors')
  await context.close()
}

// ---- phone ---------------------------------------------------------------------
{
  console.log('\nPhone')
  const { context, page, errors } = await open(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  await settled(page)
  const first = await centreOf(page, 'IH0204')
  check(first.w >= 112, `cards are readable at home (${Math.round(first.w)}px wide)`)
  await chipsInside(page, 'phone idle')
  await page.tap('#b-input')
  await page.waitForTimeout(700)
  await chipsInside(page, 'phone focused')
  await page.evaluate(() => document.activeElement.blur())
  await page.waitForTimeout(500)
  check(Math.abs(first.x - 195) < 6, 'home opens on the proudest work')
  await page.touchscreen.tap(first.x, first.y)
  await settled(page)
  const s = await state(page)
  const c = await centreOf(page, 'IH0204')
  check(s.focus === 'IH0204', 'tapping a card focuses it')
  check(c.w > 300 && c.w <= 390, `the focused card fills the width (${Math.round(c.w)}px)`)
  check(await page.evaluate(() => document.documentElement.classList.contains('is-lean')), 'the lighter phone path is on')

  // A real touch swipe, sent the way a phone sends it.
  await page.evaluate(() => window.__progress.director.home())
  await settled(page)
  const cdp = await context.newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
  const spot = await openSpot(page, { clear: 40 })
  check(Boolean(spot), 'there is open board to swipe on')
  const start = { x: Math.max(spot.x, 200), y: spot.y }
  const swipeGrip = await page.evaluate((p) => {
    const c = window.__progress.camera
    return { x: c.x, w: c.screenToWorld(p.x, p.y, c.pivot) }
  }, start)
  await touch('touchStart', start.x, start.y)
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', start.x - i * 18, start.y)
    await page.evaluate(() => new Promise(requestAnimationFrame))
  }
  const swiped = await page.evaluate((w) => {
    const c = window.__progress.camera
    return c.worldToScreen(w.x, w.y, c.pivot)
  }, swipeGrip.w)
  // The first step, before the drag starts, is absorbed, never jumped.
  check(Math.abs(swiped.x - (start.x - 162)) < 2 && Math.abs(swiped.y - start.y) < 2, `a touch drag follows the finger (${swiped.x.toFixed(0)}, ${swiped.y.toFixed(0)})`)
  await touch('touchEnd')
  await settled(page)
  // A flick at a real phone's pace (one move a frame), sent from inside the
  // page: driven from outside, each touch takes longer than a frame to arrive
  // and reads as a hand that had stopped.
  const flick = await openSpot(page, { clear: 40 })
  const flung = await page.evaluate(async (p) => {
    const stage = document.getElementById('stage')
    const c = window.__progress.camera
    const frame = () => new Promise(requestAnimationFrame)
    const send = (type, x) => stage.dispatchEvent(new PointerEvent(type, { pointerId: 21, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: p.y, bubbles: true }))
    send('pointerdown', p.x)
    for (let i = 1; i <= 8; i++) {
      await frame()
      send('pointermove', p.x + i * 14)
    }
    const before = c.x
    send('pointerup', p.x + 112)
    const gliding = c.gliding
    await frame()
    await frame()
    return { gliding, onward: before - c.x }
  }, { x: Math.min(flick.x, 200), y: flick.y })
  check(flung.gliding && flung.onward > 0, `a touch flick glides on (${flung.onward.toFixed(1)} units in two frames)`)
  await settled(page)
  check(!(await state(page)).focus, 'a swipe does not open a card')
  check(errors.length === 0, `no page errors (${errors.slice(0, 2).join(' | ') || 'none'})`)
  await context.close()
}

// ---- /sauces/ stays light ---------------------------------------------------------
// 390 bookmarks on the same engine as the 19-work board. The page may only hold
// what is on the board, and panning it may not cost much more than panning
// /progress/ does. Speed is judged against /progress/ measured in the same run on
// the same machine, so a slow runner does not fail it; the limits are generous
// (the build that lagged measured about 4x on frame time and 5x on restyling).
{
  console.log('\nSauces')

  // Drag the board about and scroll in and out, and report how the page coped.
  async function pan(context, page) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')
    const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
    await page.evaluate(() => {
      window.__gaps = []
      let last = performance.now()
      const tick = (now) => {
        window.__gaps.push(now - last)
        last = now
        window.__probe = requestAnimationFrame(tick)
      }
      window.__probe = requestAnimationFrame(tick)
    })
    const before = await metrics()
    const started = Date.now()
    await page.mouse.move(700, 300)
    await page.mouse.down()
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 4
      await page.mouse.move(700 + Math.sin(a) * 300, 300 + Math.cos(a) * 160)
      await page.waitForTimeout(16)
    }
    await page.mouse.up()
    for (let i = 0; i < 30; i++) {
      await page.mouse.wheel(0, i < 15 ? -60 : 60)
      await page.waitForTimeout(30)
    }
    await page.waitForTimeout(400)
    const seconds = (Date.now() - started) / 1000
    const after = await metrics()
    const gaps = await page.evaluate(() => {
      cancelAnimationFrame(window.__probe)
      return window.__gaps
    })
    return {
      frameMs: (seconds * 1000) / gaps.length,
      restyleMsPerSec: ((after.RecalcStyleDuration - before.RecalcStyleDuration) / seconds) * 1000,
    }
  }

  const sauces = await open(browser, {}, '', SAUCES)
  await settled(sauces.page)
  const held = await sauces.page.evaluate(() => ({
    bookmarks: window.__progress.board.cards.size,
    cards: document.querySelectorAll('.card').length,
    onBoard: [...window.__progress.board.lit].filter((node) => node.isCard).length,
    nodes: document.getElementsByTagName('*').length,
  }))
  check(held.bookmarks > 100, `the board holds many bookmarks (${held.bookmarks})`)
  check(held.cards === held.onBoard, `the page holds only the cards on the board (${held.cards} elements for ${held.bookmarks} bookmarks)`)
  check(held.cards <= 40, `home is a small set (${held.cards} cards)`)
  check(held.nodes <= 1600, `the page stays small (${held.nodes} elements; 5,851 when every card was built)`)

  // A search brings its results onto the board and nothing else; home sends them away again.
  await sauces.page.evaluate(() => window.__progress.director.apply({ query: 'shader' }))
  await settled(sauces.page)
  const found = await sauces.page.evaluate(() => ({
    cards: document.querySelectorAll('.card').length,
    onBoard: [...window.__progress.board.lit].filter((node) => node.isCard).length,
    results: window.__progress.director.getState().results.length,
  }))
  check(found.cards === found.onBoard && found.cards >= found.results, `a search holds its ${found.results} results and the cards beside them, no more (${found.cards} elements)`)
  await sauces.page.evaluate(() => window.__progress.director.home())
  await settled(sauces.page)
  check(await sauces.page.evaluate(() => document.querySelectorAll('.card').length) <= 40, 'going home puts the extra cards away')
  await sauces.page.keyboard.press('Home')
  await settled(sauces.page)

  const work = await open(browser)
  await settled(work.page)
  const reference = await pan(work.context, work.page)
  const measured = await pan(sauces.context, sauces.page)
  const ratio = measured.frameMs / reference.frameMs
  console.log(`        pan, ms per frame: /sauces/ ${measured.frameMs.toFixed(1)}, /progress/ ${reference.frameMs.toFixed(1)}; restyle ms per second: ${measured.restyleMsPerSec.toFixed(0)} and ${reference.restyleMsPerSec.toFixed(0)}`)
  check(ratio <= 2.2, `panning /sauces/ costs about what /progress/ does (${ratio.toFixed(2)}x the frame time; limit 2.2x)`)
  check(measured.restyleMsPerSec <= reference.restyleMsPerSec * 3 + 40, 'and restyles no more than a few times as much')
  check(sauces.errors.length === 0 && work.errors.length === 0, `no page errors (${[...sauces.errors, ...work.errors].slice(0, 2).join(' | ') || 'none'})`)
  await sauces.context.close()
  await work.context.close()
}

await browser.close()

console.log(`\n${checks - failures.length}/${checks} checks passed`)
if (failures.length) {
  console.log('\nFailed:')
  for (const failure of failures) console.log(`  - ${failure}`)
  process.exit(1)
}
