// Turns an X bookmarks export into the file /sauces/ reads.
//
//   node tools/sauces/build.mjs path/to/bookmarks.json
//
// Writes app/content/sauces/x.json: only what the page shows, keyed by the
// order "order" ids are given in the export (1 = most recently bookmarked).
// tools/sauces/review.json hides bookmarks and rewrites summaries that should
// not go public; it is applied by "order" number.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const input = process.argv[2]
if (!input) {
  console.error('usage: node tools/sauces/build.mjs path/to/bookmarks.json')
  process.exit(1)
}
const raw = JSON.parse(readFileSync(input, 'utf8'))
const review = JSON.parse(readFileSync(resolve(repo, 'tools/sauces/review.json'), 'utf8'))

// pbs.twimg.com serves smaller sizes on request; a card never needs more.
function small(url) {
  if (!url) return null
  if (!/^https:\/\/pbs\.twimg\.com\//.test(url)) return url
  return /\?/.test(url) ? url : `${url}?name=small`
}

const items = []
for (const b of raw.bookmarks) {
  if (review.hide[String(b.order)]) continue
  const pic = b.media.find((m) => m.url || m.preview_image_url)
  items.push({
    id: b.id,
    order: b.order,
    url: b.url,
    handle: b.author.handle,
    name: b.author.name,
    avatar: b.author.avatar ? b.author.avatar.replace('_400x400', '_normal') : null,
    date: b.date_myt,
    summary: review.summary[String(b.order)] || b.summary,
    text: b.text,
    category: b.category,
    tags: b.tags,
    try: b.try_type,
    links: b.external_links,
    cover: pic ? small(pic.url || pic.preview_image_url) : null,
    video: Boolean(pic && pic.type !== 'photo'),
    metrics: b.metrics,
  })
}

const categories = raw.categories.map((c) => ({
  name: c.name,
  description: c.description,
  count: items.filter((item) => item.category === c.name).length,
}))

const out = { source: 'x', label: 'X bookmarks', generated_at: raw.generated_at, count: items.length, categories, items }
const file = resolve(repo, 'app/content/sauces/x.json')
mkdirSync(dirname(file), { recursive: true })
writeFileSync(file, JSON.stringify(out) + '\n')
console.log(`wrote ${items.length} of ${raw.bookmarks.length} bookmarks to ${file} (${Object.keys(review.hide).length} hidden)`)
