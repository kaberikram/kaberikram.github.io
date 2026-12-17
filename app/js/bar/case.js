// A case study: one short page per work, opened from its detail.
//
// Kept short on purpose: a headline, the facts in one row, a hero picture,
// two or three sentences of overview, a few parts (a title, a line or two,
// maybe a picture and a link), then what came of it and what I learned.
// Anything not written yet is simply left out. Add ?gaps to the address to
// see, at the end of each page, the questions still open for that work.
//
// caseHtml is pure (tests call it); openCase puts the page on screen.

import { escapeHtml } from '../util.js'

const img = (name) => `../app/img/${encodeURIComponent(name)}.jpg`

function facts(work, c) {
  const rows = [
    ['Role', work.role],
    ['Team', c.team],
    ['When', work.when],
    ['Made with', (work.tools || []).join(', ')],
  ].filter(([, value]) => value)
  if (!rows.length) return ''
  return `<dl class="cs-facts">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
}

function link(item) {
  return item && item.url ? `<a class="pill" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.label)}</a>` : ''
}

function part(p) {
  return `<section class="cs-part">
      ${p.image ? `<img class="cs-pic" src="${img(p.image)}" alt="" loading="lazy">` : ''}
      <h3>${escapeHtml(p.title)}</h3>
      ${p.text ? `<p>${escapeHtml(p.text)}</p>` : ''}
      ${p.link ? `<p class="cs-link">${link(p.link)}</p>` : ''}
    </section>`
}

export function hasCase(work) {
  return Boolean(work && work.case && (work.case.overview || (work.case.parts || []).length))
}

export function caseHtml(work, { kindLabel = '', showGaps = false } = {}) {
  const c = work.case || {}
  const hero = c.hero || work.cover
  const gaps = showGaps && (c.gaps || []).length
    ? `<aside class="cs-gaps"><h3>Still to fill in</h3><ul>${c.gaps.map((g) => `<li>${escapeHtml(g)}</li>`).join('')}</ul></aside>`
    : ''
  const end = [
    c.outcome ? `<section class="cs-end"><h3>What came of it</h3><p>${escapeHtml(c.outcome)}</p></section>` : '',
    c.learned ? `<section class="cs-end"><h3>What I learned</h3><p>${escapeHtml(c.learned)}</p></section>` : '',
  ].join('')
  const links = (work.links || []).map(link).join('')
  return `
    <header class="cs-top">
      <span class="cs-crumb">Work / ${escapeHtml(work.title)}${kindLabel ? ` · ${escapeHtml(kindLabel)}` : ''}</span>
      <button type="button" class="cs-close" data-act="case-close" aria-label="Close">×</button>
    </header>
    <h2 class="cs-title">${escapeHtml(c.headline || work.title)}</h2>
    ${facts(work, c)}
    ${hero ? `<img class="cs-hero" src="${img(hero)}" alt="">` : ''}
    ${c.overview ? `<p class="cs-overview">${escapeHtml(c.overview)}</p>` : ''}
    ${(c.parts || []).map(part).join('')}
    ${end}
    ${links ? `<div class="cs-links">${links}</div>` : ''}
    ${gaps}`
}

export function openCase(work, options = {}) {
  closeCase()
  const page = document.createElement('article')
  page.id = 'case'
  page.setAttribute('role', 'dialog')
  page.setAttribute('aria-label', `${work.title}, case study`)
  const showGaps = new URLSearchParams(location.search).has('gaps')
  page.innerHTML = `<div class="cs-sheet">${caseHtml(work, { ...options, showGaps })}</div>`
  page.addEventListener('click', (e) => {
    if (e.target === page || e.target.closest('[data-act="case-close"]')) closeCase()
  })
  document.body.appendChild(page)
  addEventListener('keydown', onKey, true)
  page.querySelector('.cs-close').focus()
}

function onKey(e) {
  if (e.key !== 'Escape') return
  e.stopPropagation()
  closeCase()
}

export function closeCase() {
  const page = document.getElementById('case')
  if (page) page.remove()
  removeEventListener('keydown', onKey, true)
}
