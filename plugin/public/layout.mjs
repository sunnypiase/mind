// Measure the real wrapped cards first, then place each parent at the centre
// of the space reserved for its visible descendants.
const columnGap = 74, svgNS = 'http://www.w3.org/2000/svg'

function shape(tag, attrs, parent) {
  const el = document.createElementNS(svgNS, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent.append(el)
  return el
}
function sketch() {
  const edges = document.createElementNS(svgNS, 'svg')
  edges.id = 'edges'
  edges.setAttribute('aria-hidden', 'true')
  return edges
}
const curve = (x, y, toX, toY, bend = 46) => `M${x} ${y} C${x + bend} ${y} ${toX - bend} ${toY} ${toX} ${toY}`

function measure(b, gap) {
  b.height = b.lane ? 8 : b.el.offsetHeight
  b.width = b.lane ? 0 : b.el.offsetWidth
  b.group = b.inner.reduce((sum, child) => sum + measure(child, gap) + gap, -gap)
  b.space = Math.max(b.height, b.group)
  return b.space
}
function place(b, x, top, gap, edges, trunk) {
  b.x = x
  b.cy = top + b.space / 2
  b.right = x + b.width
  if (b.lane) return b.right
  b.el.style.left = x + 'px'
  b.el.style.top = (b.cy - b.height / 2) + 'px'
  let reach = b.right, childTop = b.cy - b.group / 2
  for (const child of b.inner) {
    reach = Math.max(reach, place(child, b.right + columnGap, childTop, gap, edges))
    childTop += child.space + gap
    if (child.lane || child.returned) continue
    const path = shape('path', { d: curve(b.right, b.cy, child.x, child.cy), 'data-from': b.n.id, 'data-to': child.n.id }, edges)
    if (trunk) path.classList.add('trunk')
    if (child.el.classList.contains('upcoming')) path.classList.add('priority')
  }
  return reach
}

export function layout(plane, tree) {
  const gap = matchMedia('(max-height: 820px)').matches ? 20 : 30
  const edges = sketch()
  return zoned(plane, tree, gap, edges)
}

// Other parents of a shared question. Cards are already placed.
export function join(plane, pairs) {
  const edges = plane.querySelector('#edges')
  for (const [from, to] of pairs) {
    const a = from.el, b = to.el
    shape('path', { d: curve(a.offsetLeft + a.offsetWidth, a.offsetTop + a.offsetHeight / 2, b.offsetLeft - 3, b.offsetTop + b.offsetHeight / 2 + 12, 90),
      class: 'joined', 'data-from': from.id, 'data-to': to.id }, edges)
  }
}

// Assign every visible card to the forest of its own stage. A lane is an empty
// row that lets a link cross the rest of a zone without passing under cards.
export function forests(tree, count) {
  const roots = Array.from({ length: count }, () => []), links = []
  function visit(b, trail) {
    b.inner = []
    const chain = [...trail, b]
    for (const child of b.children) {
      const from = b.n.stage, to = child.n.stage
      if (to === from) b.inner.push(child)
      else if (child.n.type === 'intent') roots[to].push(child)
      else if (to > from) {
        const lane = { lane: true, inner: [] }
        b.inner.push(lane)
        roots[to].push(child)
        links.push({ from: b, to: child, lane })
      } else {
        // A later stage raised this question. It still lives in its own zone.
        const host = chain.findLast(a => a.n.stage === to)
        const lane = { lane: true, inner: [] }
        child.returned = true
        if (host) host.inner.push(lane, child)
        else roots[to].push(lane, child)
        links.push({ from: b, to: child, lane, back: true, chain })
      }
      visit(child, chain)
    }
  }
  roots[tree.n.stage].push(tree)
  visit(tree, [])
  return { roots, links }
}

function zoned(plane, tree, gap, edges) {
  const pad = 120
  const titles = [...plane.querySelectorAll('.zone-title')]
  const { roots, links } = forests(tree, titles.length)
  const treeGap = gap * 3
  const sizes = roots.map(forest => forest.reduce((sum, b) => sum + measure(b, gap) + treeGap, -treeGap))
  const inner = Math.max(620, ...sizes), minWidth = Math.max(620, inner * .17)
  // A large map is seen from afar, so its titles need more room.
  const head = Math.min(1000, Math.max(190, inner * .09)), height = head + inner + head / 3
  const lands = shape('g', {}, edges), wires = shape('g', {}, edges)
  const defs = shape('defs', {}, edges)
  const zones = []
  let x = 0
  roots.forEach((forest, stage) => {
    let top = head + (inner - Math.max(0, sizes[stage])) / 2
    let tops = forest.map(b => { const at = top; top += b.space + treeGap; return at })
    if (stage === roots.length - 1) {
      // Keep the last stage level with the decisions that led to it.
      let free = head
      tops = forest.map(b => {
        const lane = links.find(l => l.to === b)?.lane
        const at = Math.max(free, (lane?.cy ?? head + inner / 2) - b.space / 2)
        free = at + b.space + treeGap
        return at
      })
      let limit = head + inner
      for (let i = forest.length - 1; i >= 0; i--) {
        tops[i] = Math.min(tops[i], limit - forest[i].space)
        limit = tops[i] - treeGap
      }
    }
    const reach = Math.max(x, ...forest.map((b, i) => place(b, x + pad, tops[i], gap, wires, b.n?.type === 'intent')))
    const zone = { x, width: Math.max(minWidth, reach + pad - x), stage }
    const cards = []
    function collect(b) { if (!b.lane) cards.push(b); b.inner.forEach(collect) }
    forest.forEach(collect)
    const up = Math.min(...cards.map(b => b.cy - b.height / 2)), down = Math.max(...cards.map(b => b.cy + b.height / 2))
    zone.box = cards.length ? { x: x + pad, y: up, width: reach - x - pad, height: down - up, anchor: forest.find(b => !b.lane).cy }
      : { x, y: 0, width: zone.width, height: head, anchor: head / 2 }
    zones.push(zone)
    shape('rect', { x, y: 0, width: zone.width, height, class: 'zone', 'data-stage': stage }, lands)
    const marker = shape('marker', { id: 'arrow' + stage, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 5, markerHeight: 5, orient: 'auto' }, defs)
    shape('path', { d: 'M0 0L8 4L0 8Z', class: 'tip', 'data-stage': stage }, marker)
    const title = titles[stage]
    title.style.cssText = `left:${x + 40}px;top:${head * .14}px;width:${zone.width - 70}px;--most:${Math.floor(Math.min((zone.width - 70) / 8.4, head * .4))}px;--low:${Math.floor(head * .24)}px`
    x += zone.width
  })

  function link(d, from, to, back) {
    shape('path', { d, 'data-from': from.n.id, 'data-to': to.n.id, class: 'crossing' + (back ? ' back' : ''), 'data-stage': to.n.stage, 'marker-end': `url(#arrow${to.n.stage})` }, wires)
  }
  // The research branches converge into one intention.
  const goal = roots[1].find(b => b.n?.type === 'intent')
  function converge(b) {
    if (b.lane) return
    if (b.inner.some(c => !c.lane)) return b.inner.forEach(converge)
    const edge = zones[0].x + zones[0].width - pad
    link(`M${b.right} ${b.cy} H${edge} C${edge + pad} ${b.cy} ${goal.x - pad} ${goal.cy} ${goal.x - 4} ${goal.cy}`, b, goal)
  }
  if (goal) roots[0].forEach(converge)
  for (const { from, to, lane, back, chain } of links) {
    const own = zones[from.n.stage], other = zones[to.n.stage]
    if (!back) {
      const edge = own.x + own.width - pad
      link(`${curve(from.right, from.cy, lane.x, lane.cy)} H${edge} C${edge + pad} ${lane.cy} ${to.x - pad} ${to.cy} ${to.x - 4} ${to.cy}`, from, to)
    } else {
      const row = chain.filter(b => b.n.stage === from.n.stage)
      const below = Math.max(...row.map(b => b.cy + b.height / 2)) + 16
      const middle = from.x + from.width / 2, enter = own.x + pad - 20, edge = other.x + other.width - pad
      link(`M${middle} ${from.cy + from.height / 2} V${below} H${enter} C${enter - pad} ${below} ${edge + pad} ${lane.cy} ${edge} ${lane.cy} H${to.x + 50} Q${to.x + 30} ${lane.cy} ${to.x + 30} ${Math.min(lane.cy + 20, to.cy - to.height / 2 - 5)} V${to.cy - to.height / 2 - 4}`, from, to, true)
    }
  }
  plane.prepend(edges)
  return { width: x, height, zones }
}

export function camera(surface, plane) {
  let x = 0, y = 0, zoom = 1, size
  const $ = id => document.getElementById(id)
  const isList = () => surface.classList.contains('list')
  const bounds = () => ({ w: surface.clientWidth, h: surface.clientHeight - 70 })
  const controller = {
    auto: true, fit, center, move, reveal, frame, onmove: null, get zoom() { return zoom },
    update(s) { size = s; if (controller.auto) fit(true); else paint() },
  }
  function paint() {
    plane.style.transform = `translate(${x}px,${y}px) scale(${zoom})`
    surface.style.backgroundPosition = `${x % 20}px ${y % 20}px`
    $('scale').textContent = Math.round(zoom * 100) + '%'
    if (size?.zones) {
      plane.style.setProperty('--zoom', zoom)
      const middle = (surface.clientWidth / 2 - x) / zoom
      const whole = x >= 0 && x + size.width * zoom <= surface.clientWidth
      controller.onmove?.(whole ? undefined : size.zones.findLast(z => z.x <= middle)?.stage ?? 0, zoom)
    }
  }
  function fit(initial = false) {
    if (!size || isList()) return
    const { w, h } = bounds()
    controller.auto = true
    // Zones are first seen as a whole, below the stage buttons.
    const top = size.zones ? 58 : 0
    const fill = Math.min(1.12, (w - 64) / size.width, (h - 36 - top) / size.height)
    zoom = Math.max(initial && !size.zones && w >= 900 ? .58 : .01, fill)
    x = Math.max(26, (w - size.width * zoom) / 2)
    y = top + (h - top - size.height * zoom) / 2 + 5
    paint()
  }
  function frame(stage) {
    const box = size?.zones?.[stage].box
    if (!box || isList()) return
    controller.auto = false
    const { w, h } = bounds()
    const whole = Math.min(1, (w - 80) / box.width, (h - 100) / box.height)
    zoom = whole < .28 ? .45 : whole
    x = box.width * zoom > w - 80 ? 40 - box.x * zoom : (w - box.width * zoom) / 2 - box.x * zoom
    const tall = box.height * zoom > h - 100
    y = tall ? h / 2 - box.anchor * zoom : 60 + (h - 60 - box.height * zoom) / 2 - box.y * zoom
    paint()
  }
  function center(el) {
    controller.auto = false
    const { w, h } = bounds()
    zoom = Math.max(.05, Math.min(Math.max(zoom, .95), (w - 44) / el.offsetWidth, (h - 24) / el.offsetHeight))
    // At a leaf, use the spare space for its ancestors rather than empty canvas.
    function align(start, extent, world, viewport) {
      if (world * zoom <= viewport - 52) return (viewport - world * zoom) / 2
      const desired = viewport / 2 - (start + extent / 2) * zoom
      return Math.min(26, Math.max(viewport - world * zoom - 26, desired))
    }
    x = align(el.offsetLeft, el.offsetWidth, size.width, w)
    y = align(el.offsetTop, el.offsetHeight, size.height, h)
    paint()
  }
  function reveal(el) {
    const rect = el.getBoundingClientRect(), view = surface.getBoundingClientRect()
    if (rect.left < 0 || rect.top < view.top || rect.right > view.right || rect.bottom > view.bottom - 60) center(el)
  }
  function move(dx, dy) {
    controller.auto = false
    x += dx
    y += dy
    paint()
  }
  function scale(value, cx, cy) {
    const { w, h } = bounds()
    cx ??= w / 2
    cy ??= h / 2
    const before = zoom
    zoom = Math.max(.03, Math.min(2.4, value))
    move((cx - x) * (1 - zoom / before), (cy - y) * (1 - zoom / before))
  }
  $('fit').onclick = () => fit()
  $('scale').onclick = () => scale(1)
  $('plus').onclick = () => scale(zoom * 1.18)
  $('minus').onclick = () => scale(zoom / 1.18)
  new ResizeObserver(() => { if (controller.auto) fit(true) }).observe(surface)
  surface.addEventListener('wheel', e => {
    if (isList()) return
    e.preventDefault()
    const rect = surface.getBoundingClientRect()
    const dy = e.deltaY * (e.deltaMode ? 30 : 1)
    scale(zoom * Math.exp(-Math.sign(dy) * Math.min(.25, Math.abs(dy) * .002)), e.clientX - rect.x, e.clientY - rect.y)
  }, { passive: false })

  const points = new Map()
  function gesture() {
    const [a, b = a] = points.values()
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) }
  }
  surface.onpointerdown = e => {
    if (isList() || e.button !== 0 || e.target.closest('button')) return
    surface.setPointerCapture(e.pointerId)
    points.set(e.pointerId, e)
    surface.classList.add('moving')
  }
  surface.onpointermove = e => {
    if (!points.has(e.pointerId)) return
    const start = gesture()
    points.set(e.pointerId, e)
    const end = gesture()
    move(end.x - start.x, end.y - start.y)
    if (start.distance && end.distance) {
      const rect = surface.getBoundingClientRect()
      scale(zoom * end.distance / start.distance, end.x - rect.x, end.y - rect.y)
    }
  }
  surface.onlostpointercapture = e => {
    points.delete(e.pointerId)
    if (!points.size) surface.classList.remove('moving')
  }
  return controller
}
