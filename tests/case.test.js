import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { caseHtml, hasCase, mediaOf, sectionsOf } from '../app/js/bar/case.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const content = JSON.parse(readFileSync(`${root}app/content/content.json`, 'utf8'))

test('case studies: every work has one, with an overview', () => {
  for (const work of content.works) {
    assert.ok(hasCase(work), work.id)
    assert.ok(work.case.headline, `${work.id} headline`)
  }
})

test('case studies: every picture and clip exists', () => {
  for (const work of content.works) {
    for (const name of mediaOf(work)) {
      const file = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.jpg`
      assert.ok(existsSync(`${root}app/img/${file}`), `${work.id}: ${file}`)
    }
  }
})

test('case studies: every live piece exists, and the home set reads in full', () => {
  for (const work of content.works) {
    for (const s of sectionsOf(work)) {
      if (s.live && !/^https?:/.test(s.live.src)) assert.ok(existsSync(`${root}app/live/${s.live.src}`), `${work.id}: ${s.live.src}`)
    }
  }
  for (const id of content.home) {
    const work = content.works.find((w) => w.id === id)
    assert.ok(sectionsOf(work).length >= 3, `${id} has a full case study`)
  }
})

test('case studies: sections get a side list and a next project', () => {
  const work = {
    title: 'T', line: 'l', links: [],
    case: { headline: 'H', sections: [{ title: 'Overview', text: 'a' }, { title: 'Problem', text: ['b', 'c'] }, { title: 'Overview', text: 'd' }], learned: [{ title: 'One', text: 'x' }] },
  }
  const html = caseHtml(work, { next: { id: 'X1', title: 'Next one' } })
  assert.ok(html.includes('class="cs-nav"'))
  assert.ok(html.includes('id="cs-overview"') && html.includes('id="cs-overview-x"'), 'repeated titles get their own anchors')
  assert.ok(html.includes('data-id="X1"') && html.includes('Next one'))
  assert.ok(html.includes('What I learned'))
})

test('case studies: gaps show only when asked for, and text is escaped', () => {
  const work = { title: 'A <b>', line: 'x', links: [], case: { overview: 'Hi <script>', parts: [], gaps: ['Which year?'] } }
  assert.ok(!caseHtml(work).includes('Which year?'))
  assert.ok(caseHtml(work, { showGaps: true }).includes('Which year?'))
  assert.ok(!caseHtml(work).includes('<script>'))
  assert.ok(!caseHtml(work).includes('<b>'))
})
