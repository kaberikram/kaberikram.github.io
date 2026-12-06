import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { adaptX, combine, createIndex, homeSample, reply, shortTitle } from '../app/js/sauces/find.js'
import { HOME, sanitizeCommand, select, vocabOf } from '../app/js/brain/command.js'

const data = JSON.parse(readFileSync(new URL('../app/content/sauces/x.json', import.meta.url), 'utf8'))
const { kinds, works } = combine([adaptX(data)])
const index = createIndex(works, kinds)
const content = { kinds, works, search: index.search }
const ask = (text, context) => reply(text, { works, kinds, index, rand: () => 0.5, context })

test('sauces: every bookmark becomes a card in a known group', () => {
  const ids = new Set(kinds.map((k) => k.id))
  assert.equal(works.length, data.items.length)
  for (const work of works) {
    assert.ok(ids.has(work.kind), work.id)
    assert.ok(work.title.length <= 46, work.title)
  }
  assert.equal(new Set(works.map((w) => w.id)).size, works.length)
})

test('sauces: hidden bookmarks stay out of the published file', () => {
  const review = JSON.parse(readFileSync(new URL('../tools/sauces/review.json', import.meta.url), 'utf8'))
  const ids = new Set(data.items.map((b) => String(b.id)))
  const tweetId = /^\d{15,20}$/
  for (const id of Object.keys(review.hide)) {
    assert.match(id, tweetId, id)
    assert.ok(!ids.has(id), id)
  }
  for (const id of Object.keys(review.summary)) {
    assert.match(id, tweetId, id)
    assert.ok(ids.has(id), id)
  }
  assert.ok(!data.items.some((b) => /\bTIC\b/.test(b.summary)))
})

test('sauces: home is the newest three of each group', () => {
  const home = homeSample(works, kinds)
  assert.equal(home.length, kinds.length * 3)
})

test('sauces: short titles', () => {
  assert.equal(shortTitle('OpenAEO: free open-source agent skill.'), 'OpenAEO')
  assert.ok(shortTitle('A very long summary that goes on and on about many things at once').endsWith('…'))
})

test('sauces: a query is a filter the board understands', () => {
  const vocab = vocabOf(content)
  const cmd = sanitizeCommand({ query: '  gaussian   splats ' }, vocab)
  assert.equal(cmd.query, 'gaussian splats')
  const found = select(works, cmd, index.search)
  assert.ok(found.length >= 3)
  assert.ok(found.every((w) => /splat|gaussian/i.test(`${w.line} ${w.text} ${w.tags}`)))
  assert.deepEqual(sanitizeCommand({}, vocab), { ...HOME, tags: [] })
})

test('sauces: an id finds itself first, then its neighbours', () => {
  const ids = index.search(works[0].id)
  assert.equal(ids[0], works[0].id)
  assert.ok(ids.length > 1)
})

test('sauces: the chat names groups, searches words, and admits nothing', () => {
  assert.equal(ask('shaders').command.kind, 'three-js-webgl-shaders')
  assert.equal(ask('inspiration').command.kind, 'inspiration-references')
  const splats = ask('gaussian splats')
  assert.equal(splats.command.query, 'gaussian splats')
  assert.match(splats.text, /saves for/)
  const hello = ask('What’s in here?')
  assert.deepEqual(hello.command, {})
  assert.match(hello.text, /390|bookmarks/)
  const none = ask('qwertyuiop')
  assert.equal(none.command, null)
  const lucky = ask('Surprise me')
  assert.equal(lucky.command.focus, lucky.command.query)
  const more = ask('More like this', { focus: works[3].id })
  assert.equal(more.command.query, works[3].id)
})
