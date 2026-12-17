import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { caseHtml, hasCase } from '../app/js/bar/case.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const content = JSON.parse(readFileSync(`${root}app/content/content.json`, 'utf8'))

test('case studies: every work has one, with an overview', () => {
  for (const work of content.works) {
    assert.ok(hasCase(work), work.id)
    assert.ok(work.case.headline, `${work.id} headline`)
  }
})

test('case studies: every picture exists', () => {
  for (const work of content.works) {
    const c = work.case
    for (const name of [c.hero, ...(c.parts || []).map((p) => p.image)].filter(Boolean)) {
      assert.ok(existsSync(`${root}app/img/${name}.jpg`), `${work.id}: ${name}.jpg`)
    }
  }
})

test('case studies: gaps show only when asked for, and text is escaped', () => {
  const work = { title: 'A <b>', line: 'x', links: [], case: { overview: 'Hi <script>', parts: [], gaps: ['Which year?'] } }
  assert.ok(!caseHtml(work).includes('Which year?'))
  assert.ok(caseHtml(work, { showGaps: true }).includes('Which year?'))
  assert.ok(!caseHtml(work).includes('<script>'))
  assert.ok(!caseHtml(work).includes('<b>'))
})
