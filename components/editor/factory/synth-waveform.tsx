"use client"

import type { EditorDecision } from "@/lib/editor/types"
import type { TimelineSegment } from "@/lib/timeline/types"
import { useEffect, useRef } from "react"

/** Procedural waveform (no audio peaks API yet). */
export function SynthWaveform({
  durationMs,
  segments,
  decisions = [],
  className,
  /** Cutflow: muted grey bars on dark. */
  variant = "default",
}: {
  durationMs: number
  segments: TimelineSegment[]
  decisions?: EditorDecision[]
  className?: string
  variant?: "default" | "cutflow"
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || durationMs <= 0) return

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const dpr = window.devicePixelRatio || 1
      const width = parent.clientWidth
      const height = parent.clientHeight
      canvas.width = Math.max(1, Math.floor(width * dpr))
      canvas.height = Math.max(1, Math.floor(height * dpr))
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      draw(canvas, durationMs, segments, decisions, dpr, variant)
    }

    resize()
    const observer = new ResizeObserver(resize)
    if (canvas.parentElement) observer.observe(canvas.parentElement)
    return () => observer.disconnect()
  }, [durationMs, segments, decisions, variant])

  return <canvas ref={canvasRef} className={className} aria-hidden />
}

function isKept(segments: TimelineSegment[], t: number) {
  for (const s of segments) {
    if (t >= s.sourceStartMs && t < s.sourceEndMs) return true
  }
  return false
}

function cutWeight(decisions: EditorDecision[], t: number) {
  let w = 0
  for (const d of decisions) {
    if (t >= d.sourceStartMs && t < d.sourceEndMs) {
      w = Math.max(w, d.effectiveAction === "remove" ? 1 : 0.55)
    }
  }
  return w
}

function draw(
  canvas: HTMLCanvasElement,
  durationMs: number,
  segments: TimelineSegment[],
  decisions: EditorDecision[],
  dpr: number,
  variant: "default" | "cutflow"
) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)

  if (variant === "cutflow") {
    ctx.fillStyle = "#161616"
    ctx.fillRect(0, 0, w, h)
  }

  const mid = h / 2
  const bars = Math.min(800, Math.floor(w / (1.4 * dpr)))
  const step = durationMs / bars

  for (let i = 0; i < bars; i++) {
    const t = i * step
    const keep = isKept(segments, t)
    const weight = cutWeight(decisions, t)
    const seed = Math.sin(i * 12.9898) * 43758.5453
    const noise = seed - Math.floor(seed)
    const base =
      variant === "cutflow"
        ? keep
          ? 0.28 + noise * 0.55
          : 0.06 + noise * 0.1
        : keep
          ? 0.35 + noise * 0.55
          : 0.08 + noise * 0.12
    const amp = mid * base * (variant === "cutflow" ? 1 : 1 - weight * 0.35)
    const x = (i / bars) * w
    const barW = Math.max(dpr, (w / bars) * 0.78)

    if (variant === "cutflow") {
      ctx.fillStyle = keep ? "#3a3a3a" : "#222222"
      ctx.fillRect(x, mid - amp, barW, amp * 2)
    } else if (weight > 0.7) {
      ctx.fillStyle = "#ff4d9a66"
      ctx.fillRect(x, mid - amp, barW, amp * 2)
    } else {
      ctx.fillStyle = keep ? "#16a34a" : "#94a3b855"
      ctx.fillRect(x, mid - amp, barW, amp * 2)
    }
  }
}
