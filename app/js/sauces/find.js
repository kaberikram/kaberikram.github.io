// /sauces/: everything saved from elsewhere, laid out on the same board as the
// work. Pure functions only, so tests import this file in Node.
//
//   sources   each source (X bookmarks today) is turned into the same shape:
//             a "work" the board can show, plus the bookmark's own facts.
//   search    free text to ids, best first. Words only, no model.
//   reply     what the chat says back, and how the board should move.
//
// To connect another source later: write an adapter that returns
// { kinds, items } in the shape adaptX does, and add it to SOURCES in main.js.

const STOP = new Set(`a an and any are about all also at be bookmark bookmarked bookmarks by can could did do does find for from get give got has have here i i'm im in is it its just like links list lists look looking me more my need of on or please post posts related saved save saves see show so some stuff that the them there these thing things this those to try tweet tweets want what whats which with you your ya yo`.split(' '))

// Ways people say a word that the bookmarks say differently.
const ALIASES = {
  '3d': ['3d', 'three'],
  threejs: ['three'],
  'three.js': ['three'],
  splat: ['splat', 'gaussian'],
  splats: ['splat', 'gaussian'],
  llm: ['model', 'llm'],
  llms: ['model', 'llm'],
  vid: ['video'],
  videos: ['video'],
  sfx: ['sound'],
  audio: ['sound', 'audio'],
  game: ['game', 'unity'],
  games: ['game', 'unity'],
  xr: ['xr', 'webxr', 'vr', 'mixed'],
  ar: ['ar', 'webxr'],
  font: ['font', 'type', 'typography'],
  fonts: ['font', 'type', 'typography'],
  tutorials: ['tutorial', 'guide', 'course'],
  tutorial: ['tutorial', 'guide', 'course'],
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}.+#-]*/gu

export function words(text) {
  return (String(text).toLowerCase().replace(/[’']/g, '').match(WORD) || [])
    .map((w) => w.replace(/[.-]+$/, ''))
    .filter(Boolean)
}

// One word, simplified so "shaders" finds "shader" and "prompts" "prompt".
function stem(word) {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

// A short title from a one-line summary: the name before a colon, or the
// first few words.
export function shortTitle(summary) {
  const text = String(summary).trim().replace(/\.$/, '')
  const colon = text.indexOf(':')
  if (colon > 1 && colon <= 42) return text.slice(0, colon)
  if (text.length <= 44) return text
  const cut = text.slice(0, 44)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 44).replace(/[,;&]$/, '')}…`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// Pastel marks for the groups, in the board's sunset family.
const DABS = ['#F2A07B', '#9CC5E8', '#F3C969', '#B7A6E8', '#8FD3B6', '#F09BB4', '#C9C2B8', '#A9D18E', '#E8B38C', '#9AB8D8']

// X bookmarks (the file tools/sauces/build.mjs writes) to board cards.
export function adaptX(data) {
  const kinds = data.categories.map((c, i) => ({
    id: slug(c.name),
    label: c.name,
    about: c.description,
    count: c.count,
    dab: DABS[i % DABS.length],
  }))
  const kindOf = new Map(kinds.map((k) => [k.label, k.id]))
  const items = data.items.map((b) => {
    const date = b.date ? new Date(b.date) : null
    // The post's own date as written in Malaysia, read straight from the text.
    const [y, m, d] = b.date ? b.date.slice(0, 10).split('-').map(Number) : [null, null, null]
    const tags = [...new Set([...(b.tags || []), ...(b.try ? [b.try] : [])].map((t) => t.toLowerCase()))]
    return {
      id: b.id,
      source: 'x',
      title: shortTitle(b.summary),
      line: b.summary,
      when: `@${b.handle}`,
      year: date ? y : null,
      month: date ? m : null,
      kind: kindOf.get(b.category),
      tags,
      proud: b.order,
      cover: b.cover,
      video: b.video,
      muted: false,
      summary: null,
      role: null,
      tools: [],
      links: [],
      // The bookmark itself.
      url: b.url,
      handle: b.handle,
      name: b.name,
      avatar: b.avatar,
      posted: date ? `${d} ${MONTHS[m - 1]} ${y}` : null,
      text: b.text,
      outLinks: b.links || [],
      try: b.try,
      metrics: b.metrics || null,
    }
  })
  return { kinds, items }
}

// Several sources into one board. Each group of each source keeps its own
// kind; works keep their source's order, sources one after another.
export function combine(sources) {
  const kinds = []
  const works = []
  let offset = 0
  for (const source of sources) {
    kinds.push(...source.kinds)
    for (const item of source.items) works.push({ ...item, proud: item.proud + offset })
    offset += source.items.length
  }
  return { kinds, works }
}

// The home board: the newest three of each group. Every card on it is a 3D
// room the browser repaints as the camera moves, so the count is the frame rate.
export function homeSample(works, kinds, perKind = 3) {
  const ids = []
  for (const kind of kinds) {
    ids.push(...works.filter((w) => w.kind === kind.id).sort((a, b) => a.proud - b.proud).slice(0, perKind).map((w) => w.id))
  }
  return ids
}

// ---- search -------------------------------------------------------------------

const WEIGHTS = { tags: 3, who: 3, title: 3, line: 2.5, kind: 2, links: 1.5, text: 1 }

export function createIndex(works, kinds) {
  const kindLabel = new Map(kinds.map((k) => [k.id, k.label]))
  const docs = works.map((work) => {
    const fields = {
      tags: work.tags.flatMap((t) => words(t.replace(/-/g, ' ')).concat(t)),
      who: words(`${work.handle || ''} ${work.name || ''}`),
      title: words(work.title),
      line: words(work.line),
      kind: words(kindLabel.get(work.kind) || ''),
      links: (work.outLinks || []).flatMap((url) => words(url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/?=&_]/g, ' '))),
      text: words(work.text || ''),
    }
    const sets = {}
    for (const [name, list] of Object.entries(fields)) sets[name] = new Set(list.map(stem))
    return { work, sets }
  })
  const byId = new Map(works.map((w) => [w.id, w]))

  // How well one bookmark answers one wanted word (any of its spellings).
  function weigh(doc, options) {
    let best = 0
    for (const [name, set] of Object.entries(doc.sets)) {
      const w = WEIGHTS[name]
      if (w <= best) continue
      for (const option of options) {
        if (set.has(option)) {
          best = w
          break
        }
        if (option.length >= 4) {
          let hit = false
          for (const word of set) {
            if (word.startsWith(option)) {
              hit = true
              break
            }
          }
          if (hit) {
            best = w * 0.8
            break
          }
        }
      }
    }
    return best
  }

  // The words of a question worth searching for, each with its spellings.
  function wanted(query) {
    return words(query)
      .filter((w) => !STOP.has(w))
      .map((w) => [...new Set([w, stem(w), ...(ALIASES[w] || [])].map(stem))])
  }

  // Bookmarks that share the most with one bookmark.
  function related(id, limit = 18) {
    const me = byId.get(id)
    if (!me) return []
    const mine = docs.find((d) => d.work.id === id)
    const scored = []
    for (const doc of docs) {
      if (doc.work.id === id) continue
      let score = doc.work.kind === me.kind ? 2 : 0
      for (const tag of me.tags) if (doc.work.tags.includes(tag)) score += 3
      for (const word of mine.sets.line) if (word.length > 3 && !STOP.has(word) && doc.sets.line.has(word)) score += 1
      if (doc.work.handle && doc.work.handle === me.handle) score += 2
      if (score >= 3) scored.push([doc.work.id, score, doc.work.proud])
    }
    scored.sort((a, b) => b[1] - a[1] || a[2] - b[2])
    return scored.slice(0, limit).map((s) => s[0])
  }

  // Free text to ids, best match first. An id answers with itself and its
  // neighbours.
  function search(query, limit = 40) {
    const q = String(query).trim()
    if (byId.has(q)) return [q, ...related(q, limit - 1)]
    const want = wanted(q)
    if (!want.length) return []
    const scored = []
    let most = 0
    for (const doc of docs) {
      let score = 0
      let hits = 0
      for (const options of want) {
        const w = weigh(doc, options)
        if (w > 0) {
          hits += 1
          score += w
        }
      }
      if (!hits) continue
      most = Math.max(most, hits)
      scored.push([doc.work.id, hits, score, doc.work.proud])
    }
    // Every word if anything has every word; otherwise the closest there is.
    const enough = want.length > 1 && most < want.length ? Math.max(1, most) : most
    // A word only in the body of a long post is a weak match; drop those when
    // stronger ones exist.
    const top = Math.max(...scored.filter((s) => s[1] >= enough).map((s) => s[2]))
    return scored
      .filter((s) => s[1] >= enough && s[2] >= top * 0.4)
      .sort((a, b) => b[1] - a[1] || b[2] - a[2] || a[3] - b[3])
      .slice(0, limit)
      .map((s) => s[0])
  }

  return { search, related, wanted }
}

// ---- the chat -------------------------------------------------------------------

const HELLO = /^(hi|hey|hello|yo|sup|hai|helo|halo|oi)\b|what('?s| is) (in )?(here|this)|^(help|categories|groups|piles|what do you have|what have you got)\b|^what can i (find|ask)/
const RANDOM = /\b(surprise|random|anything|lucky|shuffle|pick one|something|another( one)?)\b/
const MORE = /\b(more like (this|that|it)|similar|related|like this one|more of (this|that))\b/
const ALL = /^(all|everything|home|start over|reset|back|show all|clear)$/

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

// The groups a question names outright: every searched word is part of one
// group's name ("shaders", "inspiration", "game dev").
export function namedKind(index, kinds, query) {
  const want = index.wanted(query)
  if (!want.length) return null
  const fits = kinds.filter((kind) => {
    const name = new Set(words(kind.label).map(stem).concat(words(kind.label)))
    return want.every((options) => options.some((o) => name.has(o)))
  })
  return fits.length === 1 ? fits[0] : null
}

// The tags most shared by some bookmarks, leaving out ones already asked for.
export function topTags(works, skip = [], limit = 4) {
  const count = new Map()
  for (const work of works) for (const tag of work.tags) count.set(tag, (count.get(tag) || 0) + 1)
  const skipped = new Set(skip.flatMap((s) => [s, stem(s)]))
  return [...count].filter(([tag, n]) => n > 1 && !skipped.has(tag) && !skipped.has(stem(tag)))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag)
}

const SHORT = (label) => label.split(/[,&]/)[0].trim()

// What to say back to a message, and where the board should go.
// `context.focus` is the bookmark open right now, if any.
// Returns { text, command, chips }; command null leaves the board alone.
export function reply(message, { works, kinds, index, rand = Math.random, context = {} }) {
  const said = String(message).trim()
  const low = said.toLowerCase().replace(/[’']/g, "'").replace(/[?!.]+$/, '').trim()
  const kindChips = kinds.map((k) => SHORT(k.label))
  const byId = new Map(works.map((w) => [w.id, w]))

  if (!low) return { text: '', command: null, chips: [] }

  if (ALL.test(low)) {
    return { text: `Back to the whole wall: the newest few of each pile.`, command: {}, chips: ['What’s in here?', 'Surprise me'] }
  }

  if (HELLO.test(low)) {
    const total = works.length
    const list = kinds.map((k) => `${SHORT(k.label)} (${k.count ?? works.filter((w) => w.kind === k.id).length})`).join(', ')
    return {
      text: `This is where I keep what I save. ${total} bookmarks from X so far, in ${kinds.length} piles: ${list}. Ask for a pile, a word, or someone's name.`,
      command: {},
      chips: kindChips.slice(0, 5),
    }
  }

  if (MORE.test(low) && context.focus && byId.has(context.focus)) {
    const me = byId.get(context.focus)
    const near = index.related(me.id)
    return {
      text: near.length ? `${plural(near.length, 'save')} close to “${me.title}”, sharing its tags or its pile.` : `Nothing else quite like “${me.title}” yet.`,
      command: { query: me.id, focus: null },
      chips: ['Surprise me', 'What’s in here?'],
    }
  }

  if (RANDOM.test(low) && index.wanted(low.replace(RANDOM, '')).length === 0) {
    const pick = works[Math.floor(rand() * works.length)]
    return {
      text: `Here's one I saved from @${pick.handle}: ${pick.line}`,
      command: { query: pick.id, focus: pick.id },
      chips: ['Another one', 'More like this'],
    }
  }

  const kind = namedKind(index, kinds, low)
  if (kind) {
    const mine = works.filter((w) => w.kind === kind.id)
    return {
      text: `${plural(mine.length, 'save')} in ${kind.label}. ${kind.about || ''}`.trim(),
      command: { kind: kind.id },
      chips: topTags(mine, words(low)).concat(['Surprise me']),
    }
  }

  const ids = index.search(said)
  if (!ids.length) {
    return {
      text: `Nothing in my saves for “${said}” yet. Try a broader word, or one of the piles.`,
      command: null,
      chips: kindChips.slice(0, 5),
    }
  }

  const found = ids.map((id) => byId.get(id))
  const piles = new Map()
  for (const work of found) piles.set(work.kind, (piles.get(work.kind) || 0) + 1)
  const [mainKind, mainCount] = [...piles].sort((a, b) => b[1] - a[1])[0]
  const kindLabel = kinds.find((k) => k.id === mainKind).label
  const where = piles.size === 1 ? `All in ${kindLabel}.` : mainCount / found.length >= 0.5 ? `Mostly ${kindLabel}.` : `Spread over ${plural(piles.size, 'pile')}.`
  const full = ids.length >= 40 ? ' Here are the closest 40.' : ''
  const text = found.length === 1
    ? `Just one: ${found[0].line}`
    : `${plural(found.length, 'save')} for “${said}”. ${where}${full}`
  return {
    text,
    command: { query: said, focus: found.length === 1 ? found[0].id : null },
    chips: topTags(found, words(low)).concat(found.length === 1 ? ['More like this'] : []),
  }
}
