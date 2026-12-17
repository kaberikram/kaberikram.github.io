// A case study: one page per work, opened from its detail.
//
// The shape follows a good product case study: a claim for a title, the
// facts in one row (role, team, when, tools, status), a hero picture, then
// short sections, each a heading, a few lines and maybe pictures, a list of
// small points, or a live piece you can play with right on the page. It
// ends with what came of it, what I learned, links, and the next project.
// On a wide screen the section names stay on the left as you read.
//
// Older entries without `sections` still work: overview, parts, outcome and
// learned become sections. Add ?gaps to the address to see the questions
// still open for each work.
//
// caseHtml is pure (tests call it); openCase puts the page on screen.

import { escapeHtml } from '../util.js'

// A picture or clip in app/img. A bare name is a .jpg.
export function mediaPath(name) {
  const file = /\.[a-z0-9]+$/i.test(name) ? name : `${name}.jpg`
  return new URL(`../../img/${file.split('/').map(encodeURIComponent).join('/')}`, import.meta.url).href
}

const isVideo = (name) => /\.(mp4|webm)$/i.test(name)

function slug(text, i) {
  const s = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return s || `part-${i + 1}`
}

function paragraphs(text) {
  const list = Array.isArray(text) ? text : text ? [text] : []
  return list.map((p) => `<p>${escapeHtml(p)}</p>`).join('')
}

function link(item, cls = 'pill') {
  return item && item.url ? `<a class="${cls}" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.label)}</a>` : ''
}

function media(pic, { hero = false } = {}) {
  const p = typeof pic === 'string' ? { src: pic } : pic
  if (!p || !p.src) return ''
  const cls = `cs-media${hero ? ' cs-hero' : ''}${p.tall ? ' is-tall' : ''}${p.small ? ' is-small' : ''}`
  const alt = escapeHtml(p.alt || p.caption || '')
  const body = isVideo(p.src)
    ? `<video src="${mediaPath(p.src)}" autoplay muted loop playsinline preload="metadata" aria-label="${alt}"></video>`
    : `<img src="${mediaPath(p.src)}" alt="${alt}" loading="${hero ? 'eager' : 'lazy'}">`
  const caption = [p.caption ? escapeHtml(p.caption) : '', p.credit ? `<span class="cs-credit">${escapeHtml(p.credit)}</span>` : '']
    .filter(Boolean).join(' ')
  return `<figure class="${cls}">${body}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`
}

function live(l) {
  if (!l || !l.src) return ''
  const src = /^https?:/.test(l.src) ? l.src : new URL(`../../live/${l.src}`, import.meta.url).href
  return `<figure class="cs-live">
      <div class="cs-live-bar"><span class="cs-live-dot"></span>${escapeHtml(l.title || 'Try it')}</div>
      <iframe src="${escapeHtml(src)}" title="${escapeHtml(l.title || 'Live piece')}" loading="lazy" style="height:${Number(l.height) || 420}px" allow="autoplay"></iframe>
      ${l.note ? `<figcaption>${escapeHtml(l.note)}</figcaption>` : ''}
    </figure>`
}

function items(list) {
  if (!list || !list.length) return ''
  const pics = list.some((it) => it.image)
  return `<ul class="cs-items${pics ? ' has-pics' : ''}">${list.map((it) => `<li>
      ${it.image ? media(it.image) : ''}
      <strong>${escapeHtml(it.title)}</strong>${it.text ? `<span>${escapeHtml(it.text)}</span>` : ''}
    </li>`).join('')}</ul>`
}

function section(s) {
  const pics = (s.pics || (s.image ? [s.image] : []))
  return `<section class="cs-sec" id="cs-${s.id}" data-sec="${s.id}">
      <div class="cs-text">
        ${s.kicker ? `<span class="cs-kicker">${escapeHtml(s.kicker)}</span>` : ''}
        <h3>${escapeHtml(s.title)}</h3>
        ${s.quote ? `<blockquote>${escapeHtml(s.quote)}</blockquote>` : ''}
        ${paragraphs(s.text)}
        ${s.link ? `<p class="cs-link">${link(s.link)}</p>` : ''}
      </div>
      ${items(s.items)}
      ${pics.length ? `<div class="cs-pics${pics.length > 1 ? ' is-row' : ''}">${pics.map((p) => media(p)).join('')}</div>` : ''}
      ${live(s.live)}
    </section>`
}

// Every case as a list of sections, whether it was written as sections or
// in the older overview / parts form.
export function sectionsOf(work) {
  const c = work.case || {}
  let list = []
  if (Array.isArray(c.sections) && c.sections.length) {
    list = c.sections.map((s) => ({ ...s }))
  } else {
    if (c.overview) list.push({ title: 'Overview', text: c.overview })
    for (const p of c.parts || []) list.push({ title: p.title, text: p.text, image: p.image, link: p.link })
  }
  if (c.outcome) list.push({ title: 'What came of it', text: c.outcome })
  if (c.learned) {
    list.push(Array.isArray(c.learned)
      ? { title: 'What I learned', items: c.learned }
      : { title: 'What I learned', text: c.learned })
  }
  const used = new Set()
  return list.map((s, i) => {
    let id = s.id || slug(s.title, i)
    while (used.has(id)) id += '-x'
    used.add(id)
    return { ...s, id }
  })
}

// Every picture and clip a case names, for checks.
export function mediaOf(work) {
  const c = work.case || {}
  const out = []
  const add = (p) => {
    const src = typeof p === 'string' ? p : p && p.src
    if (src) out.push(src)
  }
  if (c.hero) add(c.hero)
  for (const s of sectionsOf(work)) {
    for (const p of s.pics || (s.image ? [s.image] : [])) add(p)
    for (const it of s.items || []) add(it.image)
  }
  return out
}

export function hasCase(work) {
  return sectionsOf(work).length > 0
}

function facts(work, c) {
  const rows = [
    ['Role', work.role],
    ['Team', c.team],
    ['Timeline', work.when],
    ['Made with', (work.tools || []).join(', ')],
    ['Status', c.status],
  ].filter(([, value]) => value)
  if (!rows.length) return ''
  return `<dl class="cs-facts">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
}

export function caseHtml(work, { kindLabel = '', subLabel = '', showGaps = false, next = null } = {}) {
  const c = work.case || {}
  const hero = c.hero === false ? null : (c.hero || work.cover)
  const sections = sectionsOf(work)
  const crumb = [kindLabel, subLabel].filter(Boolean).map(escapeHtml).join(' <i>/</i> ')
  const gaps = showGaps && (c.gaps || []).length
    ? `<aside class="cs-gaps"><h3>Still to fill in</h3><ul>${c.gaps.map((g) => `<li>${escapeHtml(g)}</li>`).join('')}</ul></aside>`
    : ''
  const links = (work.links || []).map((l) => link(l)).join('')
  const nav = sections.length > 2
    ? `<nav class="cs-nav" aria-label="Sections"><ol>${sections.map((s) => `<li><a href="#cs-${s.id}" data-goto="${s.id}">${escapeHtml(s.title)}</a></li>`).join('')}</ol></nav>`
    : ''
  const nextTop = next
    ? `<button type="button" class="cs-bar-next" data-act="case-next" data-id="${escapeHtml(next.id)}"><span>Next</span> ${escapeHtml(next.title)} <b aria-hidden="true">→</b></button>`
    : '<span></span>'
  const nextHtml = next
    ? `<button type="button" class="cs-next" data-act="case-next" data-id="${escapeHtml(next.id)}">
        ${next.cover ? `<img src="${mediaPath(next.cover)}" alt="" loading="lazy">` : ''}
        <span class="cs-next-text"><span>Next project</span><strong>${escapeHtml(next.title)}</strong>${next.line ? `<em>${escapeHtml(next.line)}</em>` : ''}</span>
      </button>`
    : ''
  const heroPic = typeof hero === 'string' ? { src: hero, caption: c.heroCaption, credit: c.heroCredit } : hero
  return `
    <header class="cs-bar">
      <button type="button" class="cs-back" data-act="case-close" aria-label="Back to all work"><b aria-hidden="true">←</b> All work</button>
      <span class="cs-crumb">${crumb}</span>
      ${nextTop}
    </header>
    <div class="cs-wrap">
      <div class="cs-head">
        <span class="cs-name">${escapeHtml(work.title)}</span>
        <h2 class="cs-title">${escapeHtml(c.headline || work.title)}</h2>
        ${c.intro ? `<p class="cs-intro">${escapeHtml(c.intro)}</p>` : ''}
        ${facts(work, c)}
        ${links ? `<div class="cs-links">${links}</div>` : ''}
      </div>
      ${heroPic ? media(heroPic, { hero: true }) : ''}
      <div class="cs-body${nav ? ' has-nav' : ''}">
        ${nav}
        <div class="cs-flow">
          ${sections.map(section).join('')}
          ${gaps}
        </div>
      </div>
      ${nextHtml}
    </div>`
}

let spy = null

export function openCase(work, options = {}) {
  closeCase()
  const page = document.createElement('article')
  page.id = 'case'
  page.setAttribute('role', 'dialog')
  page.setAttribute('aria-label', `${work.title}, case study`)
  const showGaps = new URLSearchParams(location.search).has('gaps')
  const next = typeof options.nextOf === 'function' ? options.nextOf(work) : null
  page.innerHTML = caseHtml(work, { ...options, next, showGaps })
  page.addEventListener('click', (e) => {
    if (e.target.closest('[data-act="case-close"]')) {
      if (history.state && history.state.caseOpen) history.back()
      else closeCase()
      return
    }
    const go = e.target.closest('[data-goto]')
    if (go) {
      e.preventDefault()
      const target = page.querySelector(`#cs-${CSS.escape(go.dataset.goto)}`)
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      if (target) target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
      return
    }
    const nextBtn = e.target.closest('[data-act="case-next"]')
    if (nextBtn && typeof options.open === 'function') options.open(nextBtn.dataset.id)
  })
  document.body.appendChild(page)
  document.documentElement.classList.add('case-open')
  // The browser's Back button closes the page, like leaving a real page.
  if (!history.state || !history.state.caseOpen) history.pushState({ caseOpen: true }, '')
  addEventListener('popstate', onPop)
  addEventListener('keydown', onKey, true)
  page.scrollTop = 0
  page.querySelector('.cs-back').focus({ preventScroll: true })
  watchSections(page)
}

// Mark the section being read in the side list.
function watchSections(page) {
  if (typeof IntersectionObserver !== 'function') return
  const links = new Map([...page.querySelectorAll('.cs-nav a')].map((a) => [a.dataset.goto, a]))
  if (!links.size) return
  spy = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      for (const a of links.values()) a.classList.remove('is-on')
      const a = links.get(entry.target.dataset.sec)
      if (a) a.classList.add('is-on')
    }
  }, { root: page, rootMargin: '-20% 0px -70% 0px' })
  for (const sec of page.querySelectorAll('.cs-sec')) spy.observe(sec)
}

function onPop() {
  closeCase()
}

function onKey(e) {
  if (e.key !== 'Escape') return
  e.stopPropagation()
  if (history.state && history.state.caseOpen) history.back()
  else closeCase()
}

export function closeCase() {
  if (spy) spy.disconnect()
  spy = null
  const page = document.getElementById('case')
  if (page) page.remove()
  document.documentElement.classList.remove('case-open')
  removeEventListener('popstate', onPop)
  removeEventListener('keydown', onKey, true)
}
