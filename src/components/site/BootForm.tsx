import { useEffect, useRef, useState } from 'react'
import { AgentCursor, BUILD_AGENTS } from '@/components/site/PageBuild'

const HOLD = 2200
const FLY_END = 2900
const DRAG_END = 4600
const DEL_END = 5200
const FADE_END = 5650

type BootBox = { x: number; y: number; w: number; h: number }
type BootUi = {
  x: number
  y: number
  chip: string
  ants: boolean
  flip: boolean
  vw: number
  vh: number
  box: BootBox | null
}

const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t))
  return 1 - (1 - x) ** 3
}

export function BootForm({ onDone }: { onDone: () => void }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [ui, setUi] = useState<BootUi | null>(null)
  const agent = BUILD_AGENTS[0]

  useEffect(() => {
    const shell = wrap.current
    if (!shell) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onDone()
      return
    }
    let raf = 0
    let ended = false
    let locked: { x0: number; y0: number; x1: number; y1: number } | null = null
    const start = performance.now()
    const tick = (now: number) => {
      if (ended) return
      const t = now - start
      const cluster = shell.querySelector('.boot-cluster')
      if (!(cluster instanceof HTMLElement)) return
      const rect = cluster.getBoundingClientRect()
      const pad = 16
      const live = {
        x0: rect.left - pad,
        y0: rect.top - pad,
        x1: rect.right + pad,
        y1: rect.bottom + pad,
      }
      if (t >= DRAG_END && !locked) {
        locked = live
        cluster.classList.add('boot-gone')
      }
      const boxAt = locked ?? live
      const { x0, y0, x1, y1 } = boxAt
      const vw = document.documentElement.clientWidth
      const vh = document.documentElement.clientHeight

      if (t >= DEL_END) {
        const p = Math.min(1, (t - DEL_END) / (FADE_END - DEL_END))
        shell.style.opacity = String(1 - p)
      }

      if (t < HOLD) {
        raf = requestAnimationFrame(tick)
        return
      }

      let x = x0
      let y = y0
      let box: BootBox | null = null
      let ants = false
      let chip = ''
      if (t < FLY_END) {
        const p = ease((t - HOLD) / (FLY_END - HOLD))
        x = -30 + (x0 + 30) * p
        y = y0 - 48 + 48 * p
      } else if (t < DRAG_END) {
        const p = ease((t - FLY_END) / (DRAG_END - FLY_END))
        x = x0 + (x1 - x0) * p
        y = y0 + (y1 - y0) * p
        box = { x: x0, y: y0, w: Math.max(0, x - x0), h: Math.max(0, y - y0) }
      } else {
        x = x1
        y = y1
        box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
        ants = true
        chip = 'DEL'
      }

      setUi({ x, y, chip, ants, flip: x > vw - 120, vw, vh, box })
      if (t >= FADE_END) {
        onDone()
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      ended = true
      cancelAnimationFrame(raf)
    }
  }, [onDone])

  return (
    <div ref={wrap} className="boot-hold" aria-hidden>
      <div className="boot-cluster">
        <span className="boot-rule boot-rule-a" />
        <div className="boot-marks">
          <i className="boot-dia" />
          <i className="boot-tri" />
          <i className="boot-sq" />
          <i className="boot-cir" />
        </div>
        <span className="boot-rule boot-rule-b" />
      </div>
      {ui?.box ? (
        <svg className="pb-svg" width={ui.vw} height={ui.vh}>
          <rect
            x={ui.box.x}
            y={ui.box.y}
            width={ui.box.w}
            height={ui.box.h}
            fill={ui.ants ? 'transparent' : 'rgba(197, 242, 64, 0.14)'}
            stroke={agent.color}
            strokeWidth="1.25"
            strokeDasharray={ui.ants ? '5 4' : undefined}
            className={ui.ants ? 'pb-ants' : undefined}
          />
        </svg>
      ) : null}
      {ui ? <AgentCursor name={agent.name} color={agent.color} x={ui.x} y={ui.y} chip={ui.chip || undefined} flip={ui.flip} /> : null}
    </div>
  )
}
