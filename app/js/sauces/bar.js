// The bar on /sauces/: the same surface as the work board's bar, talking
// about bookmarks instead of work.
//
//   idle     a pill with a few things to ask
//   typing   a line says how many saves match; the board previews them live
//   talk     what you asked and what comes back; the board moves with it
//   answer   a filtered board with nothing being said: what is showing
//   detail   one bookmark: who posted it, the full post, its links
//
// Like the work bar, it never moves a card itself: it sends the director
// Commands. What to say comes from find.js.

import { hasFilter, toHash } from '../brain/command.js'
import { escapeHtml, hashString, roughEdge } from '../util.js'
import { cue } from '../cue.js'
import { reply } from './find.js'

const STARTERS = ['What’s in here?', 'Shaders', 'Prompts to try', 'Agent skills', 'Surprise me']

function compact(n) {
  if (n == null) return null
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k`
  return String(n)
}

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return 'link'
  }
}

export function createSaucesBar({ content, director, mount }) {
  mount.innerHTML = `
    <div class="sec sec-talk"><div><div class="talk"><button type="button" class="talk-close" aria-label="Close the conversation">×</button><div id="b-talk" aria-live="polite"></div></div></div></div>
    <div class="sec sec-detail"><div id="b-detail"></div></div>
    <div class="sec sec-answer"><div id="b-answer"></div></div>
    <div class="sec sec-plan"><div><p id="b-plan" class="plan" aria-live="polite"></p></div></div>
    <form class="row" autocomplete="off">
      <div class="field">
        <input id="b-input" type="text" placeholder="Find something I saved" aria-label="Find a bookmark" enterkeyhint="search" spellcheck="false" autocapitalize="off">
      </div>
      <button class="send" type="submit" aria-label="Find"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></button>
    </form>
    <div class="sec sec-chips"><div class="chips"></div></div>`

  const $ = (selector) => mount.querySelector(selector)
  const input = $('#b-input')
  const plan = $('#b-plan')
  const detail = $('#b-detail')
  const answer = $('#b-answer')
  const chips = $('.chips')
  const talkLog = $('#b-talk')
  const sections = {
    talk: $('.sec-talk'),
    detail: $('.sec-detail'),
    answer: $('.sec-answer'),
    plan: $('.sec-plan'),
    chips: $('.sec-chips'),
  }
  const { works, kinds, index } = content
  const kindById = content.kindById

  let committed = null
  let previewing = false
  let previewTimer = 0
  let lastLength = 0
  let lastMode = null
  let talk = []
  let talking = false
  let talkView = ''
  let ownMove = false
  let lastFocus = null
  const touch = matchMedia('(pointer: coarse)').matches
  const viewKey = () => {
    const state = director.getState()
    return `${toHash(state.command)}|${state.focus || ''}`
  }
  const typing = () => input.value.trim().length > 0

  function show(name, on) {
    sections[name].classList.toggle('on', on)
    sections[name].toggleAttribute('inert', !on)
  }

  // ---- typing ---------------------------------------------------------------

  function onInput() {
    if (input.value.length > lastLength) cue('type')
    lastLength = input.value.length
    clearTimeout(previewTimer)
    if (!typing()) {
      if (previewing && committed) director.apply(committed, { url: 'none', stagger: false })
      previewing = false
      committed = null
      render()
      return
    }
    if (!committed) committed = director.getState().command
    const said = input.value.trim()
    const ids = said.length >= 2 ? index.search(said) : []
    plan.textContent = ids.length
      ? `${ids.length === 40 ? '40+' : ids.length} save${ids.length === 1 ? '' : 's'} match. Enter to ask`
      : 'Press Enter to ask'
    plan.classList.toggle('quiet', !ids.length)
    previewTimer = setTimeout(() => {
      if (ids.length) {
        previewing = true
        director.apply({ query: said }, { url: 'none' })
      } else if (previewing && committed) {
        previewing = false
        director.apply(committed, { url: 'none', stagger: false })
      }
    }, 200)
    render()
  }

  function finishTyping() {
    clearTimeout(previewTimer)
    input.value = ''
    previewing = false
    committed = null
    lastLength = 0
  }

  // ---- talk -----------------------------------------------------------------

  function ask(text) {
    const said = text.trim()
    if (!said) return
    const restore = previewing && committed ? committed : null
    finishTyping()
    const exchange = { said, reply: null, next: [], pending: true, fresh: false }
    talk.push(exchange)
    talk = talk.slice(-2)
    talking = true
    talkView = viewKey()
    if (touch) input.blur()
    render()
    const out = reply(said, { works, kinds, index, context: { focus: director.getState().focus || lastFocus } })
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const pause = reduce ? 0 : Math.min(900, 280 + out.text.length * 3)
    setTimeout(() => {
      if (!talk.includes(exchange)) return
      exchange.reply = out.text
      exchange.next = out.chips
      exchange.pending = false
      exchange.fresh = !reduce
      cue(out.command ? 'confirm' : 'unsure')
      ownMove = true
      if (out.command) director.apply(out.command, { url: 'push' })
      else if (restore) director.apply(restore, { url: 'none', stagger: false })
      ownMove = false
      talkView = viewKey()
      talking = true
      render()
    }, pause)
  }

  let talkShown = ''
  function renderTalk() {
    const key = JSON.stringify(talk.map((e) => [e.said, e.reply]))
    if (key === talkShown) return
    talkShown = key
    talkLog.innerHTML = talk.map((e, i) => `
      <div class="ex${i < talk.length - 1 ? ' past' : ''}">
        <p class="said">${escapeHtml(e.said)}</p>
        ${e.pending ? '<p class="reply dots" aria-label="Looking"><i></i><i></i><i></i></p>' : `<p class="reply${e.fresh ? ' fresh' : ''}">${escapeHtml(e.reply)}</p>`}
      </div>`).join('')
    const fresh = talkLog.querySelector('.reply.fresh')
    if (fresh) {
      const parts = fresh.textContent.split(/(\s+)/)
      fresh.textContent = ''
      let i = 0
      for (const part of parts) {
        if (!part) continue
        if (/^\s+$/.test(part)) fresh.append(part)
        else {
          const w = document.createElement('span')
          w.className = 'w'
          w.style.setProperty('--i', i++)
          w.textContent = part
          fresh.append(w)
        }
      }
      for (const e of talk) e.fresh = false
    }
    talkLog.scrollTop = talkLog.scrollHeight
  }

  function endTalk() {
    talk = []
    talking = false
    render()
  }

  $('.talk-close').addEventListener('click', () => {
    endTalk()
    input.focus()
  })
  $('.row').addEventListener('submit', (e) => {
    e.preventDefault()
    if (typing()) ask(input.value)
  })
  input.addEventListener('input', onInput)
  input.addEventListener('focus', () => {
    mount.classList.add('is-open')
    render()
  })
  input.addEventListener('blur', () => {
    // Late, so a tap on a suggestion lands before the suggestions fold away.
    setTimeout(() => {
      if (typing() || document.activeElement === input) return
      mount.classList.remove('is-open')
      render()
    }, 180)
  })
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    if (typing()) {
      input.value = ''
      onInput()
    } else if (talking) endTalk()
    else input.blur()
  })
  addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
    const tag = e.target && e.target.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    e.preventDefault()
    input.focus()
  })

  // ---- the sentence: what the board is showing, with blanks to change it ----
  //
  // As on the work board: "Here are my [latest] saves [from every pile]
  // [of any type], shown as [a board]." Each blank is a Kertas word on a
  // paper scrap; tapping one opens a smooth menu anchored on it.

  const SORTS = [['proud', 'latest'], ['recent', 'newest-posted'], ['oldest', 'oldest-posted']]
  const LAYOUTS = [['scatter', 'a board'], ['grid', 'a grid'], ['timeline', 'a timeline'], ['stack', 'a stack']]
  const TYPES = [['prompt', 'prompts'], ['skill', 'skills'], ['resource', 'resources']]
  const typeTags = new Set(TYPES.map(([tag]) => tag))
  let openSlot = null
  let note = null // { text, at }: said once when a pick matched nothing

  const short = (label) => label.split(/[,&]/)[0].trim()
  const sortText = (c) => (c.sort ? SORTS.find(([v]) => v === c.sort)[1] : c.query ? 'closest' : 'latest')
  const typeOf = (c) => c.tags.find((t) => typeTags.has(t)) || null

  function slot(name, text) {
    return `<button type="button" class="slot${openSlot === name ? ' is-open' : ''}" data-slot="${name}" aria-expanded="${openSlot === name}">${escapeHtml(text)}</button>`
  }

  function optionsFor(name, c) {
    if (name === 'sort') {
      const list = SORTS.map(([v, t]) => [v, t, (c.sort || (c.query ? null : 'proud')) === v])
      return c.query ? [['closest', 'closest', !c.sort], ...list] : list
    }
    if (name === 'layout') return LAYOUTS.map(([v, t]) => [v, t, c.layout === v])
    if (name === 'type') return [['any', 'of any type', !typeOf(c)], ...TYPES.map(([v, t]) => [v, `that are ${t}`, typeOf(c) === v])]
    if (name === 'query') return [['keep', `“${c.query}”`, true], ['clear', 'anything', false]]
    return [['any', 'from every pile', !c.kind], ...kinds.map((k) => [k.id, `in ${short(k.label)}`, c.kind === k.id])]
  }

  function renderAnswer(state) {
    const c = state.command
    const n = state.results.length
    const related = c.query && content.byId.has(c.query)
    const kindText = c.kind ? `in ${short(kindById.get(c.kind).label)}` : 'from every pile'
    const type = typeOf(c)
    const about = related
      ? ` close to “${escapeHtml(content.byId.get(c.query).title)}”`
      : c.query ? ` matching ${slot('query', `“${c.query}”`)}` : ''
    const count = hasFilter(c) ? `${n} save${n === 1 ? '' : 's'}` : `${n} of ${works.length} saves`
    answer.innerHTML = `<p class="sentence">Here are my ${slot('sort', sortText(c))} saves ${slot('kind', kindText)} ${slot('type', type ? `that are ${TYPES.find(([v]) => v === type)[1]}` : 'of any type')}${about}, shown as ${slot('layout', LAYOUTS.find(([v]) => v === c.layout)[1])}. <span class="count">${count}</span></p>${note && note.at === toHash(c) ? `<p class="note">${escapeHtml(note.text)}</p>` : ''}`
    answer.querySelectorAll('.slot').forEach((el) => cut(el, `${el.dataset.slot}:${el.textContent}`, 1.1))
    renderMenu()
  }

  function cut(el, seed, amount) {
    const w = el.offsetWidth
    const h = el.offsetHeight
    if (!w || !h) return
    el.style.setProperty('--rough', roughEdge(hashString(seed), amount, { w, h }))
  }

  // The menu floats outside the bar so its rounded edge does not clip it.
  const menu = document.createElement('div')
  menu.className = 'slot-menu'
  menu.setAttribute('role', 'listbox')
  document.body.append(menu)
  let menuFollow = 0

  function renderMenu() {
    const anchor = openSlot && answer.querySelector(`.slot[data-slot="${openSlot}"]`)
    if (!anchor || !sections.answer.classList.contains('on')) {
      menu.classList.remove('on')
      cancelAnimationFrame(menuFollow)
      return
    }
    const options = optionsFor(openSlot, director.getState().command)
    menu.dataset.for = openSlot
    menu.innerHTML = options.map(([value, text, on]) => `<button type="button" role="option" aria-selected="${on}" class="opt${on ? ' on' : ''}" data-value="${escapeHtml(value)}">${escapeHtml(text)}</button>`).join('')
    placeMenu(anchor)
    menu.classList.add('on')
    cancelAnimationFrame(menuFollow)
    const until = performance.now() + 700
    const follow = () => {
      const current = openSlot && answer.querySelector(`.slot[data-slot="${openSlot}"]`)
      if (!current) return
      placeMenu(current)
      if (performance.now() < until) menuFollow = requestAnimationFrame(follow)
    }
    menuFollow = requestAnimationFrame(follow)
  }

  function placeMenu(anchor) {
    const word = anchor.getBoundingClientRect()
    const current = menu.querySelector('.opt.on') || menu.firstElementChild
    const width = Math.max(menu.offsetWidth, word.width + 24)
    const height = menu.offsetHeight
    const pad = 8
    let left = word.left + word.width / 2 - width / 2
    let top = word.top + word.height / 2 - (current.offsetTop + current.offsetHeight / 2)
    left = Math.min(Math.max(pad, left), innerWidth - width - pad)
    top = Math.min(Math.max(pad, top), innerHeight - height - pad)
    menu.style.minWidth = `${Math.round(word.width + 24)}px`
    menu.style.left = `${Math.round(left)}px`
    menu.style.top = `${Math.round(top)}px`
    menu.style.transformOrigin = `${Math.round(word.left + word.width / 2 - left)}px ${Math.round(word.top + word.height / 2 - top)}px`
  }

  function closeMenu() {
    if (!openSlot) return false
    openSlot = null
    renderAnswer(director.getState())
    return true
  }

  answer.addEventListener('click', (e) => {
    const target = e.target.closest('.slot')
    if (!target) return
    openSlot = openSlot === target.dataset.slot ? null : target.dataset.slot
    cue('shape')
    renderAnswer(director.getState())
  })

  menu.addEventListener('click', (e) => {
    const target = e.target.closest('.opt')
    if (!target) return
    const c = director.getState().command
    const next = { ...c, tags: [...c.tags], focus: null }
    const value = target.dataset.value
    if (openSlot === 'sort') next.sort = value === 'closest' || (value === 'proud' && !c.query) ? null : value
    else if (openSlot === 'layout') next.layout = value
    else if (openSlot === 'type') next.tags = [...next.tags.filter((t) => !typeTags.has(t)), ...(value === 'any' ? [] : [value])]
    else if (openSlot === 'query') {
      if (value === 'clear') next.query = null
    } else if (openSlot === 'kind') {
      next.kind = value === 'any' ? null : value
      next.limit = null
    }
    openSlot = null
    menu.classList.remove('on')
    director.apply(next)
    // Nothing matched all of it: the board fell back to everything. Say so.
    const got = director.getState().command
    if (hasFilter(next) && toHash(got) !== toHash({ ...next, focus: null })) {
      note = { text: 'Nothing matched all of that, so here is everything.', at: toHash(got) }
      cue('unsure')
    } else {
      note = null
      cue('confirm')
    }
    render()
  })

  addEventListener('pointerdown', (e) => {
    if (!openSlot || menu.contains(e.target) || e.target.closest('.slot')) return
    closeMenu()
  }, true)
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !openSlot) return
    e.stopPropagation()
    e.preventDefault()
    closeMenu()
  }, true)
  addEventListener('resize', () => closeMenu())

  // ---- detail: one bookmark ---------------------------------------------------

  function renderWork(state) {
    const work = content.byId.get(state.focus)
    const kind = kindById.get(work.kind)
    const at = state.results.indexOf(work.id)
    const many = at >= 0 && state.results.length > 1
    const m = work.metrics || {}
    const facts = [['Saved on X', compact(m.bookmarks)], ['Likes', compact(m.likes)], ['Views', compact(m.views)]]
      .filter(([, v]) => v)
      .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')
    const out = work.outLinks.slice(0, 3).map((url) => `<a class="pill" href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(host(url))}</a>`).join('')
    const copy = work.try === 'prompt' || work.try === 'skill'
      ? `<button type="button" class="pill" data-act="copy">Copy the ${work.try}</button>`
      : ''
    detail.innerHTML = `
      <div class="d-top">
        <span class="d-kind"><i class="dab" style="--dab:${kind.dab}"></i>${escapeHtml(kind.label)}${work.try ? ` · ${escapeHtml(work.try)} to try` : ''}</span>
        <span class="d-nav">
          ${many ? `<button type="button" data-act="prev" aria-label="Previous save">‹</button><span class="d-count">${at + 1} of ${state.results.length}</span><button type="button" data-act="next" aria-label="Next save">›</button>` : ''}
          <button type="button" data-act="close" aria-label="Close">×</button>
        </span>
      </div>
      <h2 class="d-title">${escapeHtml(work.line)}</h2>
      <p class="d-line d-who">${work.avatar ? `<img src="${escapeHtml(work.avatar)}" alt="" width="18" height="18" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : ''}<span>${escapeHtml(work.name)} <b>@${escapeHtml(work.handle)}</b>${work.posted ? ` · ${escapeHtml(work.posted)}` : ''}</span></p>
      <p class="d-summary d-text">${escapeHtml(work.text)}</p>
      ${facts ? `<dl class="d-facts">${facts}</dl>` : ''}
      <div class="d-actions">
        <a class="pill dark" href="${escapeHtml(work.url)}" target="_blank" rel="noopener">Open on X</a>
        ${out}${copy}
        <button type="button" class="pill" data-act="more">More like this</button>
      </div>`
  }

  detail.addEventListener('click', async (e) => {
    const target = e.target.closest('button')
    if (!target) return
    const act = target.dataset.act
    const state = director.getState()
    if (act === 'close') director.back()
    else if (act === 'next') director.next(1)
    else if (act === 'prev') director.next(-1)
    else if (act === 'more') ask('More like this')
    else if (act === 'copy') {
      const work = content.byId.get(state.focus)
      try {
        await navigator.clipboard.writeText(work.text)
        target.textContent = 'Copied'
        cue('confirm')
      } catch {
        target.textContent = 'Select the text above to copy'
      }
    }
  })

  // ---- chips ----------------------------------------------------------------

  let chipsShown = ''
  function setChips(list) {
    const html = list.map((text) => `<button type="button" class="chip">${escapeHtml(text)}</button>`).join('')
    if (html === chipsShown) return
    chipsShown = html
    chips.innerHTML = html
  }
  chips.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip')
    if (chip) ask(chip.textContent)
  })

  // ---- render ---------------------------------------------------------------

  function render() {
    const state = director.getState()
    if (state.focus) lastFocus = state.focus
    const isTyping = typing()
    const isTalk = talking && talk.length > 0
    const hasDetail = !isTalk && !isTyping && Boolean(state.focus)
    // The sentence is how the board is filtered, so it is always there
    // when nothing else is being said.
    const hasAnswer = !isTalk && !isTyping && !hasDetail
    const mode = isTalk ? 'talk' : isTyping ? 'typing' : hasDetail ? 'detail' : hasAnswer ? 'answer' : 'idle'

    if (isTalk || talkLog.firstChild) renderTalk()
    if (isTalk) {
      const last = talk[talk.length - 1]
      setChips(last.pending ? [] : last.next)
    } else setChips(STARTERS)
    show('talk', isTalk)
    if (hasAnswer) renderAnswer(state)
    if (hasDetail) renderWork(state)
    show('detail', hasDetail)
    show('answer', hasAnswer)
    if (!hasAnswer && openSlot) {
      openSlot = null
      renderMenu()
    }
    show('plan', isTyping)
    // Things to ask show while the bar is open, under the sentence.
    const open = mount.classList.contains('is-open')
    show('chips', (mode === 'answer' && open) || (isTalk && !isTyping && chipsShown !== ''))
    if (lastMode && mode !== lastMode && mode !== 'typing' && lastMode !== 'typing' && mode !== 'talk' && lastMode !== 'talk') cue('shape')
    lastMode = mode
    mount.dataset.mode = mode
    input.placeholder = mode === 'talk' ? 'Ask for something else' : mode === 'detail' ? 'Find something else' : 'Find something I saved'
  }

  director.subscribe(() => {
    // Moving the board by hand (a card, a key, Back) steps the talk aside;
    // our own answers keep it.
    if (talking && !previewing && !ownMove && viewKey() !== talkView) talking = false
    render()
  })

  // ---- keep the camera clear of the bar --------------------------------------

  function measure() {
    return Math.round(mount.getBoundingClientRect().height + parseFloat(getComputedStyle(mount).bottom || '0') + 18)
  }
  director.setInset({ bottom: measure() })
  let settle = 0
  let lastInset = measure()
  new ResizeObserver(() => {
    clearTimeout(settle)
    settle = setTimeout(() => {
      const next = measure()
      if (Math.abs(next - lastInset) < 8) return
      lastInset = next
      director.setInset({ bottom: next })
      if (!typing()) director.reframe()
    }, 220)
  }).observe(mount)

  render()
  return { ask, focus: () => input.focus() }
}
