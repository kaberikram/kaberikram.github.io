// Just enough of a document for board.js to build cards in Node. It counts
// what is done to the page, so a test can say how much work a frame did.

export function createDocument() {
  const doc = {
    created: 0,
    createElement(tag) {
      doc.created++
      return element(doc, tag)
    },
  }
  return doc
}

function element(doc, tag) {
  const classes = new Set()
  const stub = new Map()
  const el = {
    tag,
    ownerDocument: doc,
    parentNode: null,
    dataset: {},
    // Every style write is counted; assigning a property goes through the proxy.
    writes: 0,
    props: new Map(),
    classList: {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      toggle: (name, on) => {
        const want = on === undefined ? !classes.has(name) : Boolean(on)
        if (want) classes.add(name)
        else classes.delete(name)
        return want
      },
      contains: (name) => classes.has(name),
    },
    set className(value) {
      classes.clear()
      value.split(/\s+/).filter(Boolean).forEach((n) => classes.add(n))
    },
    get className() {
      return [...classes].join(' ')
    },
    setAttribute() {},
    // Inner parts are stand-ins: board.js only styles, appends to and empties them.
    querySelector(selector) {
      if (!stub.has(selector)) stub.set(selector, element(doc, selector))
      return stub.get(selector)
    },
    querySelectorAll() {
      return []
    },
    append() {},
    remove() {
      if (el.parentNode) el.parentNode.removeChild(el)
    },
    set innerHTML(value) {
      el.html = value
    },
  }
  el.style = new Proxy({ setProperty() { el.writes++ } }, {
    set(target, key, value) {
      if (target[key] !== value) el.writes++
      target[key] = value
      return true
    },
  })
  return el
}

// The element a board hangs its cards in.
export function createWorld(doc) {
  const world = element(doc, 'div')
  world.children = []
  world.appendChild = (child) => {
    world.insertBefore(child, null)
    return child
  }
  world.insertBefore = (child, before) => {
    if (child.parentNode) child.parentNode.removeChild(child)
    const at = before ? world.children.indexOf(before) : -1
    if (at < 0) world.children.push(child)
    else world.children.splice(at, 0, child)
    child.parentNode = world
    return child
  }
  world.removeChild = (child) => {
    world.children.splice(world.children.indexOf(child), 1)
    child.parentNode = null
    return child
  }
  return world
}
