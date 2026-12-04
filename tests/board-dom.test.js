// The board's promise about the page: it holds the cards on the board and
// does per-frame work for those alone. Run against a fake document that counts
// what is built and written.

import test from 'node:test'
import assert from 'node:assert/strict'
import { rng } from '../app/js/util.js'
import { createDocument, createWorld } from './fake-dom.js'

// cue() announces on the window.
globalThis.dispatchEvent ??= () => true
const { createBoard } = await import('../app/js/board/board.js')

const VIEW = { cx: 500, cy: 400, w: 1000, h: 800, rx: 0, ry: 0 }
const POSE = { x: 0, y: 0, z: 0, r: 0, s: 1, o: 1 }

function setup(count = 390) {
  const doc = createDocument()
  const world = createWorld(doc)
  const works = Array.from({ length: count }, (_, i) => ({
    id: `w${i}`,
    proud: i + 1,
    title: `Bookmark ${i}`,
    line: `One line about ${i}`,
    when: '@someone',
    cover: i % 4 === 0 ? null : `https://img.example/${i}.jpg`,
  }))
  const board = createBoard({ world, content: { works } })
  const ids = works.map((w) => w.id)
  // A pose for every card: the first `lit` on the board, the rest unseen.
  const poses = (litIds, extra = {}) => new Map(ids.map((id) => [id, { ...POSE, ...(litIds.includes(id) ? extra : {}), o: litIds.includes(id) ? 1 : 0 }]))
  const cards = () => world.children
  return { doc, world, board, ids, poses, cards }
}

// Every card is at the middle of the screen.
const lookAt = (board, { focal = 300, distance = () => 300 } = {}) => {
  let visits = 0
  board.look(
    (z) => {
      visits++
      return distance(z)
    },
    focal,
    { ...VIEW, project: () => ({ x: VIEW.cx, y: VIEW.cy, scale: 1 }) },
  )
  return visits
}

test('board: 390 bookmarks, 27 on the board, 27 elements', () => {
  const { board, ids, poses, cards, doc } = setup()
  board.jump(poses(ids.slice(0, 27)))
  assert.equal(board.cards.size, 390)
  assert.equal(cards().length, 27)
  assert.equal(board.mounted, 27)
  assert.ok(doc.created <= 27 * 2, `built ${doc.created} elements for 27 cards`)
})

test('board: a card gets an element when it arrives, loses it when it leaves, and stays in stacking order', () => {
  const { board, ids, poses, cards } = setup(60)
  board.jump(poses(ids.slice(10, 20)))
  board.setTargets(poses(ids.slice(0, 5).concat(ids.slice(12, 16))), { instant: true })
  assert.equal(cards().length, 9)
  const order = cards().map((el) => Number(el.dataset.id.slice(1)))
  assert.deepEqual(order, [0, 1, 2, 3, 4, 12, 13, 14, 15], 'the lowest rank sits first, however late it was built')
  for (const el of cards()) assert.equal(el.parentNode.children.includes(el), true)
})

test('board: elements are exactly the cards on the board, through any sequence of views', () => {
  const { board, ids, poses, cards } = setup(120)
  const rand = rng(11)
  for (let round = 0; round < 60; round++) {
    const on = ids.filter(() => rand() < 0.2)
    board.setTargets(poses(on), { instant: rand() < 0.5, stagger: rand() < 0.5 ? 20 : 0 })
    for (let frame = 0; frame < 40; frame++) {
      board.step(0.016)
      lookAt(board)
      // Never a card on the page that is not on the board, and (the camera not
      // having passed anything here) never a card on the board without one.
      for (const el of cards()) assert.ok(board.lit.has(board.cards.get(el.dataset.id)), `round ${round}: ${el.dataset.id} is on the page but off the board`)
      for (const node of board.lit) assert.ok(node.el, `round ${round}: ${node.work.id} is on the board but has no element`)
      assert.equal(board.mounted, cards().length)
    }
  }
})

test('board: look() visits only the cards on the board', () => {
  const { board, ids, poses } = setup()
  board.jump(poses(ids.slice(0, 27)))
  const visits = lookAt(board)
  assert.equal(visits, 27)
  assert.ok(visits < board.cards.size / 10)
})

test('board: a frame with nothing moving does no work', () => {
  const { board, ids, poses, cards } = setup()
  board.setTargets(poses(ids.slice(0, 27)), { stagger: 30 })
  for (let i = 0; i < 400; i++) board.step(0.016)
  lookAt(board)
  const writes = cards().reduce((n, el) => n + el.writes, 0)
  assert.equal(board.step(0.016), false, 'the springs are at rest')
  lookAt(board)
  assert.equal(cards().reduce((n, el) => n + el.writes, 0), writes, 'and the page is not touched')
})

test('board: only moving cards are stepped', () => {
  const { board, ids, poses } = setup()
  board.jump(poses(ids.slice(0, 27)))
  assert.equal(board.step(0.016), false)
  board.lift(ids[3], { z: 40, s: 1.05 })
  let moving = 0
  const watched = board.cards.get(ids[3]).sp
  const step = watched.step.bind(watched)
  watched.step = (dt) => { moving++; return step(dt) }
  assert.equal(board.step(0.016), true)
  assert.equal(moving, 1)
})

test('board: a card well off screen leaves the render tree and is not repainted until it is back', () => {
  const { board, ids, poses, cards } = setup(30)
  board.jump(poses(ids.slice(0, 6)))
  // The fake camera puts a card's world x straight onto the screen.
  const project = (x) => ({ x: 500 + x, y: 400, scale: 1 })
  const look = () => board.look(() => 300, 300, { ...VIEW, project })
  const [el0, el1] = [board.cards.get(ids[0]).el, board.cards.get(ids[1]).el]
  look()
  assert.equal(el0.style.display, '')
  // w0 goes five screens to the right.
  board.carry(ids[0], 5000, 0)
  board.step(0.016)
  look()
  assert.equal(el0.style.visibility, 'hidden')
  assert.equal(el0.style.display, 'none')
  assert.equal(el1.style.display, '', 'the cards in view are untouched')
  // Moving it about out there does not touch its element.
  const before = el0.writes
  board.carry(ids[0], 5200, 0)
  board.step(0.016)
  look()
  assert.equal(el0.writes, before)
  // Back in view: shown again and painted where it is now.
  board.carry(ids[0], 0, 0)
  board.step(0.016)
  look()
  assert.equal(el0.style.display, '')
  assert.match(el0.style.transform, /translate3d\(0\.00px/)
  assert.equal(cards().length, 6, 'it kept its element throughout')
})

test('board: the focused card is never taken out of the render tree, so it can take focus', () => {
  const { board, ids, poses } = setup(10)
  board.jump(poses(ids.slice(0, 3)))
  board.setTargets(new Map([...poses(ids.slice(0, 3))].map(([id, pose]) => [id, id === ids[0] ? { ...pose, x: 9000, focus: true } : pose])), { instant: true })
  board.look(() => 300, 300, { ...VIEW, project: (x) => ({ x: 500 + x, y: 400, scale: 1 }) })
  const el = board.cards.get(ids[0]).el
  assert.equal(el.style.display, '')
  assert.equal(el.classList.contains('is-focus'), true)
  // ...and one that was taken out comes back when it becomes the focus.
  board.setTargets(new Map([...poses(ids.slice(0, 3))].map(([id, pose]) => [id, id === ids[1] ? { ...pose, x: 9000 } : pose])), { instant: true })
  board.look(() => 300, 300, { ...VIEW, project: (x) => ({ x: 500 + x, y: 400, scale: 1 }) })
  const other = board.cards.get(ids[1]).el
  assert.equal(other.style.display, 'none')
  board.setTargets(new Map([...poses(ids.slice(0, 3))].map(([id, pose]) => [id, id === ids[1] ? { ...pose, x: 9000, focus: true } : pose])), { instant: true })
  assert.equal(other.style.display, '')
})

test('board: far cards switch to the plain look, and a card on the line does not flicker', () => {
  const { board, ids, poses } = setup(5)
  board.jump(poses(ids.slice(0, 1)))
  const el = board.cards.get(ids[0]).el
  const at = (distance) => lookAt(board, { focal: 300, distance: () => distance })
  at(300 * 8)
  assert.equal(el.classList.contains('is-far'), true)
  at(300 * 1.6)
  assert.equal(el.classList.contains('is-far'), true, 'in the gap it stays far')
  at(300)
  assert.equal(el.classList.contains('is-far'), false)
  at(300 * 1.6)
  assert.equal(el.classList.contains('is-far'), false, 'and in the gap it stays near')
})

test('board: a card built again after it left keeps its look', () => {
  const { board, ids, poses } = setup(5)
  board.jump(poses(ids.slice(0, 1), { dim: true }))
  assert.equal(board.cards.get(ids[0]).el.classList.contains('is-dim'), true)
  board.setTargets(poses([]), { instant: true })
  assert.equal(board.cards.get(ids[0]).el, null)
  board.setTargets(poses(ids.slice(0, 1), { soft: true }), { instant: true })
  const el = board.cards.get(ids[0]).el
  assert.equal(el.classList.contains('is-soft'), true)
  assert.equal(el.classList.contains('is-dim'), false)
})
