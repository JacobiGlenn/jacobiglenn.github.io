import { useLayoutEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

export const BUILD_AGENTS = [
  { name: 'SIGNAL', color: '#c5f240' },
  { name: 'WIRE', color: '#7ec8c8' },
  { name: 'FORGE', color: '#ff6a2a' },
  { name: 'HEX', color: '#e85dff' },
  { name: 'GHOST', color: '#ffe14a' },
  { name: 'NIGHT', color: '#7aa2ff' },
] as const

const PIECE = '.site-card, .exp-card, .blog-row, .hud-frame'
const SKIP = '.card-sweep, .sr-only'
const seen = new Set<string>()

type PartKind = 'type' | 'media' | 'chip'
type StepKind = 'fill' | 'stroke' | 'corners' | 'type' | 'media' | 'click'

type Step = {
  kind: StepKind
  el: HTMLElement
  block: HTMLElement
  agent: number
  dur: number
  fill: string
  rule?: boolean
}

type Job = Step & { start: number }

type Box = { x: number; y: number; w: number; h: number }

type Shape = {
  key: string
  color: string
  opacity: number
  d?: string
  len?: number
  offset?: number
  ants?: boolean
  box?: Box
  fill?: string
  ring?: { x: number; y: number; r: number }
  caret?: { x: number; y: number; h: number }
}

type CursorView = {
  key: string
  name: string
  color: string
  x: number
  y: number
  chip?: string
  flip: boolean
}

type Frame = { vw: number; vh: number; shapes: Shape[]; cursors: CursorView[] }

function layerKinds(o: { fill: boolean; frame: boolean; parts: PartKind[] }) {
  const kinds: string[] = []
  if (o.fill) kinds.push('fill')
  kinds.push('stroke')
  if (o.frame) kinds.push('corners')
  for (const part of o.parts) {
    kinds.push(part === 'media' ? 'media' : 'type')
    if (part === 'chip') kinds.push('click')
  }
  return kinds
}

if (import.meta.env.DEV) {
  const card = layerKinds({ fill: true, frame: true, parts: ['media', 'type', 'chip'] })
  console.assert(card.join(',') === 'fill,stroke,corners,media,type,type,click', 'layer order')
  console.assert(layerKinds({ fill: false, frame: false, parts: ['type'] }).join(',') === 'stroke,type', 'plain type')
}

const r1 = (n: number) => Math.round(n * 10) / 10
const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

function viewSize() {
  return {
    vw: document.documentElement.clientWidth,
    vh: document.documentElement.clientHeight,
  }
}

function paintedBg(bg: string) {
  if (!bg || bg === 'transparent') return false
  const m = /rgba?\(([^)]+)\)/.exec(bg)
  if (!m) return true
  const bits = m[1].split(',').map((s) => Number(s.trim()))
  return bits.length < 4 || bits[3] > 0.05
}

function chipLike(el: HTMLElement) {
  if (el.matches('a, button, .exp-tag')) return true
  if (!el.matches('span')) return false
  const box = el.getBoundingClientRect()
  if (box.height < 8 || box.height > 56 || box.width < 8) return false
  return getComputedStyle(el).borderTopWidth !== '0px'
}

function isMedia(el: HTMLElement) {
  if (el.matches('img, video, canvas, svg, pre')) return true
  if (el.childElementCount > 10) return true
  const hasText = el.querySelector('h1, h2, h3, h4, p, li')
  const hasPic = el.querySelector('img, video, canvas, svg, pre')
  return !!hasPic && !hasText
}

function collectParts(block: HTMLElement) {
  const out: { el: HTMLElement; kind: PartKind }[] = []
  const walk = (el: HTMLElement) => {
    for (const kid of el.children) {
      if (!(kid instanceof HTMLElement) || kid.matches(SKIP)) continue
      if (kid.matches('h1, h2, h3, h4, p, li')) {
        out.push({ el: kid, kind: 'type' })
        continue
      }
      if (isMedia(kid)) {
        out.push({ el: kid, kind: 'media' })
        continue
      }
      const rich = kid.querySelector('h1, h2, h3, h4, p, img, video, canvas')
      if ((kid.matches('a, button') || chipLike(kid)) && !rich) {
        out.push({ el: kid, kind: 'chip' })
        continue
      }
      const direct = [...kid.childNodes].some((n) => n.nodeType === 3 && (n.textContent || '').trim())
      if (direct && kid.children.length === 0) {
        out.push({ el: kid, kind: chipLike(kid) ? 'chip' : 'type' })
        continue
      }
      walk(kid)
    }
  }
  walk(block)
  return out.filter(({ el }) => {
    const rect = el.getBoundingClientRect()
    return rect.width > 4 && rect.height > 4
  })
}

function typeDur(el: HTMLElement) {
  const chars = Math.min((el.innerText || '').trim().length, 90)
  const lh = parseFloat(getComputedStyle(el).lineHeight)
  const lines = Math.max(1, Math.round(el.getBoundingClientRect().height / (Number.isFinite(lh) ? lh : 22)))
  return Math.min(3400, Math.max(1100, chars * 38 + Math.max(0, lines - 1) * 320))
}

function buildSteps(block: HTMLElement, agent0: number): Step[] {
  const fill = paintedBg(getComputedStyle(block).backgroundColor)
  const frame = block.classList.contains('hud-frame')
  const parts = collectParts(block)
  const steps: Step[] = []
  const add = (kind: StepKind, el: HTMLElement, dur: number) => {
    steps.push({
      kind,
      el,
      block,
      agent: (agent0 + steps.length) % BUILD_AGENTS.length,
      dur,
      fill: getComputedStyle(block).backgroundColor,
    })
  }
  if (fill) add('fill', block, 1500)
  const border = parseFloat(getComputedStyle(block).borderTopWidth)
  const rule = block.classList.contains('hero-plate')
  if (frame || border > 0 || rule) {
    add('stroke', block, rule ? 1100 : 1800)
    steps[steps.length - 1].rule = rule
  }
  if (frame) add('corners', block, 1300)
  if (!parts.length && (block.innerText || '').trim()) add('type', block, typeDur(block))
  for (const part of parts) {
    add(part.kind === 'media' ? 'media' : 'type', part.el, part.kind === 'media' ? 1200 : typeDur(part.el))
    if (part.kind === 'chip') add('click', part.el, 620)
  }
  if (block.matches('a, button, .site-card, .blog-row, .exp-card')) add('click', block, 780)
  return steps
}

function arm(block: HTMLElement, steps: Step[]) {
  block.classList.add('pb-build')
  if (steps.some((step) => step.kind === 'stroke')) block.classList.add('pb-no-stroke')
  block.style.pointerEvents = 'none'
  if (steps.some((s) => s.kind === 'fill')) block.classList.add('pb-no-fill')
  if (steps.some((s) => s.kind === 'corners')) block.classList.add('pb-no-corners')
  for (const step of steps) {
    if ((step.kind === 'type' || step.kind === 'media') && step.el !== block) step.el.classList.add('pb-part')
    if (step.kind === 'type' && step.el === block) step.el.style.clipPath = 'inset(0 100% 0 0)'
  }
}

function clearEl(block: HTMLElement) {
  block.classList.remove('pb-ghost', 'pb-build', 'pb-no-fill', 'pb-no-stroke', 'pb-no-corners', 'pb-hot', 'pb-on', 'pb-part')
  block.style.pointerEvents = ''
  block.style.clipPath = ''
  block.style.opacity = ''
  block.style.transform = ''
  block.querySelectorAll('.pb-part, .pb-on, .pb-hot').forEach((node) => {
    node.classList.remove('pb-part', 'pb-on', 'pb-hot')
    if (node instanceof HTMLElement) {
      node.style.clipPath = ''
      node.style.opacity = ''
      node.style.transform = ''
    }
  })
}

function settle(step: Step) {
  if (step.kind === 'fill') step.block.classList.remove('pb-no-fill')
  if (step.kind === 'stroke') step.block.classList.remove('pb-no-stroke')
  if (step.kind === 'corners') step.block.classList.remove('pb-no-corners')
  if (step.kind === 'type' || step.kind === 'media') {
    step.el.classList.add('pb-on')
    step.el.style.clipPath = ''
    step.el.style.transform = ''
    step.el.style.opacity = ''
  }
  if (step.kind === 'click') step.el.classList.remove('pb-hot')
}

function rectPath(x: number, y: number, w: number, h: number, t: number) {
  const segs = [
    [w, 0],
    [0, h],
    [-w, 0],
    [0, -h],
  ]
  let d = `M ${r1(x)} ${r1(y)}`
  let cx = x
  let cy = y
  let u = Math.min(1, Math.max(0, t)) * 4
  for (const [dx, dy] of segs) {
    if (u <= 0) break
    const f = Math.min(1, u)
    cx += dx * f
    cy += dy * f
    d += ` L ${r1(cx)} ${r1(cy)}`
    u -= 1
  }
  return { d, x: cx, y: cy }
}

function typePoint(el: HTMLElement, t: number) {
  el.classList.add('pb-on')
  const rect = el.getBoundingClientRect()
  const lh = parseFloat(getComputedStyle(el).lineHeight)
  const lineH = Number.isFinite(lh) && lh > 0 ? lh : rect.height || 18
  const lines = Math.max(1, Math.round(rect.height / lineH))
  if (lines <= 1) {
    el.style.clipPath = `inset(0 ${(1 - t) * 100}% 0 0)`
    return { x: rect.left + rect.width * t, y: rect.top + rect.height * 0.72, h: Math.min(rect.height, 22) }
  }
  const pos = t * lines
  const line = Math.min(lines - 1, Math.floor(pos))
  const frac = Math.min(1, pos - line)
  const bottom = ((lines - line - 1) / lines) * 100
  el.style.clipPath = `inset(0 ${(1 - frac) * 100}% ${bottom}% 0)`
  return { x: rect.left + rect.width * frac, y: rect.top + lineH * line + lineH * 0.8, h: Math.min(lineH, 22) }
}

function paintJob(job: Job, now: number, shape: Shape, cursor: CursorView) {
  const raw = (now - job.start) / job.dur
  const t = smooth(raw)
  const rect = job.el.getBoundingClientRect()
  const agent = BUILD_AGENTS[job.agent]
  cursor.x = rect.left
  cursor.y = rect.top
  if (job.kind === 'fill') {
    const k = 1 - t
    const x = rect.left + 36 * k
    const y = rect.top + 22 * k
    shape.box = { x, y, w: rect.width, h: rect.height }
    shape.fill = job.fill || '#0e1410'
    shape.color = agent.color
    if (raw > 0.88) job.block.classList.remove('pb-no-fill')
    shape.opacity = raw > 0.88 ? 1 - (raw - 0.88) / 0.12 : 1
    cursor.x = x
    cursor.y = y
    cursor.chip = 'FILL'
    return
  }
  if (job.kind === 'stroke') {
    const box = job.block.getBoundingClientRect()
    if (job.rule) {
      const x2 = box.left + 48 * t
      shape.d = `M ${r1(box.left)} ${r1(box.top + 1)} L ${r1(x2)} ${r1(box.top + 1)}`
      cursor.x = x2
      cursor.y = box.top
      cursor.chip = 'STROKE'
      if (raw > 0.9) job.block.classList.remove('pb-no-stroke')
      return
    }
    if (raw < 0.22) {
      const p = smooth(raw / 0.22)
      cursor.x = box.left + 8 + (box.width * 0.42) * p
      cursor.y = box.top + 8 + box.height * 0.28 * p
      cursor.chip = 'CLICK'
      if (raw > 0.12) shape.ring = { x: box.left + box.width * 0.45, y: box.top + box.height * 0.3, r: (raw - 0.12) * 40 }
      return
    }
    const drawn = rectPath(box.left, box.top, box.width, box.height, (raw - 0.22) / 0.78)
    shape.d = drawn.d
    cursor.x = drawn.x
    cursor.y = drawn.y
    cursor.chip = 'STROKE'
    if (raw > 0.94) job.block.classList.remove('pb-no-stroke')
    return
  }
  if (job.kind === 'corners') {
    const box = job.block.getBoundingClientRect()
    const s = 10
    const first = raw < 0.5
    const u = smooth(first ? raw / 0.5 : (raw - 0.5) / 0.5)
    const bracket = (x: number, y: number, hx: number, hy: number, p: number) => {
      const a = Math.min(1, p * 2)
      const b = Math.max(0, p * 2 - 1)
      const y1 = y + hy * (1 - a)
      const x2 = x + hx * b
      let d = `M ${r1(x)} ${r1(y + hy)} L ${r1(x)} ${r1(y1)}`
      if (b > 0) d += ` L ${r1(x2)} ${r1(y)}`
      return { d, x: b > 0 ? x2 : x, y: b > 0 ? y : y1 }
    }
    const tl = bracket(box.left, box.top, s, s, 1)
    const live = first ? bracket(box.left, box.top, s, s, u) : bracket(box.right, box.bottom, -s, -s, u)
    shape.d = first ? live.d : `${tl.d} ${live.d}`
    cursor.x = live.x
    cursor.y = live.y
    cursor.chip = 'CORNER'
    if (raw > 0.92) job.block.classList.remove('pb-no-corners')
    return
  }
  if (job.kind === 'type') {
    const at = typePoint(job.el, t)
    cursor.x = at.x
    cursor.y = at.y - 2
    cursor.chip = 'TYPE'
    if (Math.floor(now / 380) % 2 === 0) shape.caret = { x: at.x, y: at.y - at.h, h: at.h }
    return
  }
  if (job.kind === 'media') {
    const k = 1 - t
    job.el.classList.add('pb-on')
    job.el.style.opacity = String(0.4 + 0.6 * t)
    job.el.style.transform = `translate(${r1(18 * k)}px, ${r1(12 * k)}px)`
    const live = job.el.getBoundingClientRect()
    shape.box = { x: live.left, y: live.top, w: live.width, h: live.height }
    shape.ants = true
    shape.opacity = 1 - Math.max(0, t - 0.8) / 0.2
    cursor.x = live.left
    cursor.y = live.top
    cursor.chip = 'PLACE'
    return
  }
  job.el.classList.add('pb-on', 'pb-hot')
  const live = job.el.getBoundingClientRect()
  const p = smooth(Math.min(1, raw / 0.55))
  cursor.x = live.left + (live.width * 0.45) * p
  cursor.y = live.top + live.height * 0.55 * p
  cursor.chip = 'EDIT'
  shape.box = { x: live.left - 3, y: live.top - 3, w: live.width + 6, h: live.height + 6 }
  shape.ants = true
  if (raw > 0.62 && raw < 0.88) {
    shape.ring = { x: cursor.x + 4, y: cursor.y + 4, r: (raw - 0.62) * 40 }
  }
}

function frameFor(jobs: Job[], now: number): Frame {
  const { vw, vh } = viewSize()
  const shapes: Shape[] = []
  const cursors: CursorView[] = []
  jobs.forEach((job, i) => {
    const raw = (now - job.start) / job.dur
    if (raw < 0 || raw > 1) return
    const agent = BUILD_AGENTS[job.agent]
    const shape: Shape = { key: `s${i}-${job.start}`, color: agent.color, opacity: 1 }
    const cursor: CursorView = {
      key: `c${i}-${job.agent}`,
      name: agent.name,
      color: agent.color,
      x: 0,
      y: 0,
      flip: false,
    }
    paintJob(job, now, shape, cursor)
    cursor.flip = cursor.x > vw - 120
    if (shape.d || shape.box || shape.ring || shape.caret) shapes.push(shape)
    cursors.push(cursor)
  })
  return { vw, vh, shapes, cursors }
}

function collectBlocks(root: HTMLElement) {
  const page = root.firstElementChild
  if (!(page instanceof HTMLElement)) return []
  const blocks: HTMLElement[] = []
  const piece = (el: Element) => el.matches(PIECE)
  for (const child of page.children) {
    if (!(child instanceof HTMLElement)) continue
    if (piece(child)) {
      blocks.push(child)
      continue
    }
    const inner = [...child.querySelectorAll<HTMLElement>(PIECE)]
    const tops = inner.filter((el) => !inner.some((other) => other !== el && other.contains(el)))
    if (!tops.length) {
      blocks.push(child)
      continue
    }
    for (const node of child.children) {
      if (!(node instanceof HTMLElement)) continue
      const hits = tops.filter((el) => el === node || node.contains(el))
      if (!hits.length || hits.includes(node) || hits.length === 1) blocks.push(node)
      else blocks.push(...hits)
    }
  }
  return [...new Set(blocks)].filter((el) => {
    const rect = el.getBoundingClientRect()
    return rect.width > 8 && rect.height > 8
  })
}

function whenBootClears(cb: () => void) {
  if (!document.querySelector('.boot-hold')) {
    cb()
    return () => {}
  }
  const obs = new MutationObserver(() => {
    if (!document.querySelector('.boot-hold')) {
      obs.disconnect()
      cb()
    }
  })
  obs.observe(document.body, { childList: true, subtree: true })
  return () => obs.disconnect()
}

export function AgentCursor({
  name,
  color,
  x,
  y,
  chip,
  flip,
}: {
  name: string
  color: string
  x: number
  y: number
  chip?: string
  flip?: boolean
}) {
  return (
    <div className={flip ? 'pb-cursor pb-flip' : 'pb-cursor'} style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
        <path d="M1 1 L1 15.2 L5.1 11.3 L8.4 17 L10.7 16 L7.3 10.2 L12.6 10.2 Z" fill={color} stroke="#070908" strokeWidth="0.8" />
      </svg>
      <span className="pb-tag" style={{ color, borderColor: color }}>
        {name}
      </span>
      {chip ? (
        <span className="pb-chip" style={{ color, borderColor: color }}>
          {chip}
        </span>
      ) : null}
    </div>
  )
}

export function PageBuild() {
  const { pathname } = useLocation()
  const [frame, setFrame] = useState<Frame | null>(null)

  useLayoutEffect(() => {
    const root = document.getElementById('content')
    if (!root || seen.has(pathname)) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      seen.add(pathname)
      return
    }
    const blocks = collectBlocks(root)
    if (!blocks.length) {
      seen.add(pathname)
      return
    }
    const scripts = blocks.map((block, i) => {
      const steps = buildSteps(block, i * 2)
      arm(block, steps)
      return { steps, next: 0, job: null as Job | null, open: false }
    })
    let live = true
    let raf = 0
    let stopWatch = () => {}
    let started = false

    const finish = () => {
      if (!live) return
      live = false
      cancelAnimationFrame(raf)
      blocks.forEach(clearEl)
      setFrame(null)
    }

    const run = () => {
      const t0 = performance.now()
      let duo = false
      const loop = (now: number) => {
        if (!live) return
        // shortcut: anything still queued after 60s snaps in; raise this if a long page should play out
        if (now - t0 > 60000) {
          finish()
          return
        }
        for (const run of scripts) {
          const job = run.job
          if (!job || (now - job.start) / job.dur < 1) continue
          settle(job)
          run.job = null
          run.next += 1
          duo = true
          if (run.next >= run.steps.length) run.open = false
        }
        const slots = duo ? 3 : 1
        const working = () => scripts.filter((run) => run.open).length
        for (const run of scripts) {
          if (run.job || run.next >= run.steps.length) continue
          if (!run.open && working() >= slots) continue
          const step = run.steps[run.next]
          run.open = true
          run.job = { ...step, start: now + (run.next === 0 ? 0 : 200) }
        }
        const active = scripts.flatMap((run) => (run.job ? [run.job] : []))
        if (scripts.every((run) => run.next >= run.steps.length && !run.job)) {
          finish()
          return
        }
        setFrame(frameFor(active, now))
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    }

    const begin = () => {
      if (!live || started) return
      started = true
      seen.add(pathname)
      run()
    }

    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        if (!live) return
        stopWatch = whenBootClears(begin)
      })
    })

    return () => {
      live = false
      cancelAnimationFrame(raf)
      stopWatch()
      blocks.forEach(clearEl)
      setFrame(null)
    }
  }, [pathname])

  if (!frame || (!frame.shapes.length && !frame.cursors.length)) return null
  return (
    <div className="pb-layer" aria-hidden>
      <svg className="pb-svg" width={frame.vw} height={frame.vh}>
        {frame.shapes.map((s) => (
          <g key={s.key} opacity={s.opacity}>
            {s.d ? (
              <path d={s.d} fill="none" stroke={s.color} strokeWidth="1.5" strokeLinejoin="miter" />
            ) : null}
            {s.box ? (
              <rect
                x={s.box.x}
                y={s.box.y}
                width={Math.max(0, s.box.w)}
                height={Math.max(0, s.box.h)}
                fill={s.fill ?? 'none'}
                stroke={s.color}
                strokeWidth="1.25"
                strokeDasharray={s.ants ? '5 4' : undefined}
                className={s.ants ? 'pb-ants' : undefined}
              />
            ) : null}
            {s.ring ? <circle cx={s.ring.x} cy={s.ring.y} r={s.ring.r} fill="none" stroke={s.color} strokeWidth="1" /> : null}
            {s.caret ? <rect x={s.caret.x} y={s.caret.y} width="1.5" height={s.caret.h} fill={s.color} /> : null}
          </g>
        ))}
      </svg>
      {frame.cursors.map((c) => (
        <AgentCursor key={c.key} name={c.name} color={c.color} x={c.x} y={c.y} chip={c.chip} flip={c.flip} />
      ))}
    </div>
  )
}
