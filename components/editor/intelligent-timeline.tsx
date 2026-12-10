"use client"

import type { PlaybackTime } from "@/lib/editor/use-timeline-player"
import type { EditorDecision } from "@/lib/editor/types"
import type { TimelineSegment } from "@/lib/timeline/types"
import { cn } from "@/lib/utils"
import {
  LocateFixed,
  Maximize,
  RotateCcw,
  Scissors,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react"

const MIN_ZOOM = 1
const MAX_ZOOM = 400
const DEFAULT_ZOOM = 12
/** Initial density once the viewport is measured (~5 s per 100 px). */
const DEFAULT_PX_PER_SECOND = 22
const ZOOM_STEP = 1.5

/** Theme tokens live in globals.css (`--tl-*`, light + `.dark`). */
const PALETTE_VARS = {
  bg: "--tl-bg",
  fg: "--tl-fg",
  border: "--tl-border",
  surface: "--tl-surface",
  surfaceBorder: "--tl-surface-border",
  panel: "--tl-panel",
  orange: "--tl-orange",
  orangeText: "--tl-orange-text",
  hatch: "--tl-hatch",
  hatchStripe: "--tl-hatch-stripe",
  barCut: "--tl-bar-cut",
  label: "--tl-label",
  ruler: "--tl-ruler",
  tickMajor: "--tl-tick-major",
  tickMinor: "--tl-tick-minor",
  icon: "--tl-icon",
  badgeText: "--tl-badge-text",
  playhead: "--tl-playhead",
} as const

type PaletteKey = keyof typeof PALETTE_VARS
type Palette = Record<PaletteKey, string>

/** CSS `var(...)` references for DOM styles. */
const COLORS = Object.fromEntries(
  Object.entries(PALETTE_VARS).map(([key, name]) => [key, `var(${name})`])
) as Palette

/** Resolved values for the canvas, which can't read `var(...)`. */
function readPalette(element: Element): Palette {
  const style = getComputedStyle(element)
  return Object.fromEntries(
    Object.entries(PALETTE_VARS).map(([key, name]) => [
      key,
      style.getPropertyValue(name).trim() || "#888",
    ])
  ) as Palette
}

const HATCH_CSS = `repeating-linear-gradient(45deg, ${COLORS.hatchStripe} 0 1.8px, ${COLORS.hatch} 1.8px 4.6px)`

// Track geometry, CSS px from the top of the track area.
const RULER_H = 21
const LABEL_Y = 6
const MAJOR_TICK_TOP = 15.5
const MINOR_TICK_TOP = 18
const BADGE_TOP = 21.5
const BADGE_H = 18
const PANEL_TOP = 44
const PANEL_H = 180
const PANEL_RADIUS = 6
const TRACK_H = PANEL_TOP + PANEL_H
const CAP_H = 3

const BAR_PITCH = 3.2
const BAR_WIDTH = 2.2
const BAR_INSET = 10
const HATCH_PERIOD = 6.5
const HATCH_STRIPE = 2.5

/** Cuts shorter than this get no text badge. */
const BADGE_MIN_MS = 150
/** Below this density badges would pile up, so only caps/stubs are drawn. */
const BADGE_MIN_PX_PER_SECOND = 8

const TICK_STEPS_MS = [
  1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000,
  600_000,
]
const MIN_MAJOR_SPACING_PX = 80
const MINOR_DIVISIONS = 5

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function sourceSpan(startMs: number, endMs: number, durationMs: number) {
  return {
    left: `${(startMs / durationMs) * 100}%`,
    width: `${((endMs - startMs) / durationMs) * 100}%`,
  }
}

function majorTickStepMs(pxPerMs: number) {
  if (pxPerMs <= 0) return TICK_STEPS_MS[TICK_STEPS_MS.length - 1]
  const target = MIN_MAJOR_SPACING_PX / pxPerMs
  return (
    TICK_STEPS_MS.find((step) => step >= target) ??
    TICK_STEPS_MS[TICK_STEPS_MS.length - 1]
  )
}

function sumMs(items: { sourceStartMs: number; sourceEndMs: number }[]) {
  return items.reduce(
    (sum, item) => sum + Math.max(0, item.sourceEndMs - item.sourceStartMs),
    0
  )
}

/** `3:30` / `30:30` / `1:02:05`. */
function formatClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  }
  return `${m}:${String(s).padStart(2, "0")}`
}

/** French decimal seconds: `27,4 s` / `0 s`. */
function formatFrSecondsValue(ms: number) {
  const rounded = Math.round((Math.max(0, ms) / 1000) * 10) / 10
  return rounded % 1 === 0
    ? String(Math.round(rounded))
    : rounded.toFixed(1).replace(".", ",")
}

function formatFrSeconds(ms: number) {
  if (ms >= 60_000) return formatClock(ms)
  return `${formatFrSecondsValue(ms)} s`
}

/** Cut badges: `−0,4 s`. */
function formatCutBadge(ms: number) {
  return `−${formatFrSecondsValue(ms)} s`
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count > 1 ? many : one}`
}

function cutKindLabel(type: string) {
  switch (type) {
    case "silence":
      return "Silence"
    case "filler":
      return "Hésitation"
    case "repetition":
      return "Répétition"
    case "false_start":
      return "Faux départ"
    default:
      return type
  }
}

type EffectiveCut = {
  id: string
  type: string
  label: string
  sourceStartMs: number
  sourceEndMs: number
  preview: EditorDecision | null
}

/** Gaps between KEEP segments — what playback actually skips. */
function effectiveCutsFromSegments(
  segments: TimelineSegment[],
  durationMs: number,
  decisions: EditorDecision[]
): EffectiveCut[] {
  if (durationMs <= 0 || segments.length === 0) return []

  const sorted = segments
    .slice()
    .sort((a, b) => a.sourceStartMs - b.sourceStartMs)
  const gaps: { start: number; end: number }[] = []
  let cursor = 0
  for (const segment of sorted) {
    if (segment.sourceStartMs > cursor + 1) {
      gaps.push({ start: cursor, end: segment.sourceStartMs })
    }
    cursor = Math.max(cursor, segment.sourceEndMs)
  }
  if (cursor < durationMs - 1) {
    gaps.push({ start: cursor, end: durationMs })
  }

  const removes = decisions.filter((d) => d.effectiveAction === "remove")

  return gaps.map((gap) => {
    const overlapping = removes.filter(
      (d) => d.sourceEndMs > gap.start && d.sourceStartMs < gap.end
    )
    let silenceScore = 0
    let hesitationScore = 0
    let best: EditorDecision | null = null
    let bestOverlap = 0
    for (const d of overlapping) {
      const overlap =
        Math.min(d.sourceEndMs, gap.end) - Math.max(d.sourceStartMs, gap.start)
      if (overlap <= 0) continue
      if (d.type === "silence") silenceScore += overlap
      else hesitationScore += overlap
      if (overlap > bestOverlap) {
        bestOverlap = overlap
        best = d
      }
    }
    const type =
      hesitationScore > silenceScore ? (best?.type ?? "filler") : "silence"
    return {
      // One detection can overlap several gaps: key by the gap, not the detection.
      id: `gap-${gap.start}-${gap.end}`,
      type,
      label: cutKindLabel(type),
      sourceStartMs: gap.start,
      sourceEndMs: gap.end,
      preview: best,
    }
  })
}

// --- Procedural waveform (no audio peaks API yet) ---------------------------

function hash01(n: number) {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return s - Math.floor(s)
}

function smoothNoise(x: number) {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return hash01(i) * (1 - u) + hash01(i + 1) * u
}

/** 0..1 bar height: word-like bursts, near-flat in silences. */
function barAmplitude(timeMs: number, index: number, silent: boolean) {
  const detail = hash01(index)
  if (silent) return 0.04 + detail * 0.08
  const word = smoothNoise(timeMs / 240)
  if (word < 0.3) return 0.05 + detail * 0.1
  return (0.3 + word * 0.7) * (0.55 + detail * 0.45)
}

// --- Source ↔ edited (output) time --------------------------------------------
// The ruler is labelled in edited time so it matches the player clock; cut
// gaps have no edited time, so they get no ticks.

/** First segment whose source end is after `sourceMs` (segments sorted). */
function segmentIndexAtSource(segments: TimelineSegment[], sourceMs: number) {
  let lo = 0
  let hi = segments.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (segments[mid].sourceEndMs <= sourceMs) lo = mid + 1
    else hi = mid
  }
  return lo
}

function sourceToOutput(segments: TimelineSegment[], sourceMs: number) {
  const i = segmentIndexAtSource(segments, sourceMs)
  if (i >= segments.length) {
    return segments.length ? segments[segments.length - 1].outputEndMs : 0
  }
  const seg = segments[i]
  // Inside a cut: snap to where edited time resumes.
  if (sourceMs < seg.sourceStartMs) return seg.outputStartMs
  return seg.outputStartMs + (sourceMs - seg.sourceStartMs)
}

function outputToSource(segments: TimelineSegment[], outputMs: number) {
  let lo = 0
  let hi = segments.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (segments[mid].outputEndMs <= outputMs) lo = mid + 1
    else hi = mid
  }
  if (lo >= segments.length) return null
  const seg = segments[lo]
  return seg.sourceStartMs + Math.max(0, outputMs - seg.outputStartMs)
}

function drawTrack(
  canvas: HTMLCanvasElement,
  {
    originX,
    trackWidth,
    width: bufferWidth,
    durationMs,
    cuts,
    segments,
  }: {
    /** Track x of the canvas' left edge (the canvas scrolls with the track). */
    originX: number
    trackWidth: number
    /** Drawn width: the visible window plus margins on both sides. */
    width: number
    durationMs: number
    cuts: EffectiveCut[]
    /** KEEP segments sorted by source time. */
    segments: TimelineSegment[]
  }
) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const palette = readPalette(canvas)
  const dpr = window.devicePixelRatio || 1
  const width = Math.max(1, bufferWidth)
  const pixelWidth = Math.round(width * dpr)
  const pixelHeight = Math.round(TRACK_H * dpr)
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight
  canvas.style.width = `${width}px`
  canvas.style.height = `${TRACK_H}px`
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, TRACK_H)
  if (durationMs <= 0 || trackWidth <= 0) return

  const pxPerMs = trackWidth / durationMs
  const xAt = (ms: number) => ms * pxPerMs - originX
  const startMs = originX / pxPerMs
  const endMs = (originX + width) / pxPerMs

  // Ruler in edited time (matches the player clock): ticks sit where edited
  // time hits a round value, so they skip over cut gaps.
  const majorMs = majorTickStepMs(pxPerMs)
  const minorMs = majorMs / MINOR_DIVISIONS
  const fontFamily = getComputedStyle(canvas).fontFamily || "sans-serif"
  ctx.font = `500 11px ${fontFamily}`
  ctx.textBaseline = "top"
  const edited = segments.length > 0
  const toSource = (ms: number) =>
    edited ? outputToSource(segments, ms) : ms <= durationMs ? ms : null
  const rulerStart = edited ? sourceToOutput(segments, startMs) : startMs
  const rulerEnd = edited ? sourceToOutput(segments, endMs) : endMs
  const firstTick = Math.max(
    0,
    Math.floor(rulerStart / minorMs) - MINOR_DIVISIONS
  )
  const lastTick = Math.ceil(rulerEnd / minorMs) + 1
  for (let k = firstTick; k <= lastTick; k++) {
    const ms = k * minorMs
    const sourceMs = toSource(ms)
    if (sourceMs == null) break
    const x = Math.round(xAt(sourceMs))
    const major = k % MINOR_DIVISIONS === 0
    const top = major ? MAJOR_TICK_TOP : MINOR_TICK_TOP
    ctx.fillStyle = major ? palette.tickMajor : palette.tickMinor
    ctx.fillRect(x, top, 1, RULER_H - top)
    if (major) {
      ctx.fillStyle = palette.ruler
      ctx.fillText(formatClock(ms), x + 2, LABEL_Y)
    }
  }

  // Waveform panel (its rounded background is a fixed DOM layer behind).
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, PANEL_TOP, width, PANEL_H)
  ctx.clip()

  const panelBottom = PANEL_TOP + PANEL_H

  // Hatched cut columns, stripes anchored to the track so they don't swim.
  for (const cut of cuts) {
    if (cut.sourceEndMs < startMs || cut.sourceStartMs > endMs) continue
    const x0 = xAt(cut.sourceStartMs)
    const x1 = Math.max(x0 + 1, xAt(cut.sourceEndMs))
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0, PANEL_TOP, x1 - x0, PANEL_H)
    ctx.clip()
    ctx.fillStyle = palette.hatch
    ctx.fillRect(x0, PANEL_TOP, x1 - x0, PANEL_H)
    ctx.fillStyle = palette.hatchStripe
    const kFrom = Math.floor(
      (x0 + originX - panelBottom - HATCH_STRIPE) / HATCH_PERIOD
    )
    const kTo = Math.ceil((x1 + originX - PANEL_TOP) / HATCH_PERIOD)
    ctx.beginPath()
    for (let k = kFrom; k <= kTo; k++) {
      const c = k * HATCH_PERIOD - originX
      ctx.moveTo(c + PANEL_TOP, PANEL_TOP)
      ctx.lineTo(c + HATCH_STRIPE + PANEL_TOP, PANEL_TOP)
      ctx.lineTo(c + HATCH_STRIPE + panelBottom, panelBottom)
      ctx.lineTo(c + panelBottom, panelBottom)
      ctx.closePath()
    }
    ctx.fill()
    ctx.restore()
  }

  // Bars: orange when kept, grey inside cuts.
  const mid = PANEL_TOP + PANEL_H / 2
  const maxHalf = PANEL_H / 2 - BAR_INSET
  const firstBar = Math.max(0, Math.floor(originX / BAR_PITCH))
  const lastBar = Math.ceil((originX + width) / BAR_PITCH)
  let cutIndex = 0
  for (let i = firstBar; i <= lastBar; i++) {
    const trackX = i * BAR_PITCH
    const timeMs = (trackX + BAR_WIDTH / 2) / pxPerMs
    if (timeMs > durationMs) break
    while (cutIndex < cuts.length && cuts[cutIndex].sourceEndMs <= timeMs) {
      cutIndex++
    }
    const cut =
      cutIndex < cuts.length && cuts[cutIndex].sourceStartMs <= timeMs
        ? cuts[cutIndex]
        : null
    const half = Math.max(
      1,
      barAmplitude(timeMs, i, cut?.type === "silence") * maxHalf
    )
    ctx.fillStyle = cut ? palette.barCut : palette.orange
    ctx.fillRect(trackX - originX, mid - half, BAR_WIDTH, half * 2)
  }

  ctx.restore()
}

export type TimelineCut = Pick<
  EffectiveCut,
  "id" | "type" | "label" | "sourceStartMs" | "sourceEndMs"
>

/** A source range the user forced to keep (undo needs `overrideId`). */
export type KeptRange = {
  sourceStartMs: number
  sourceEndMs: number
  overrideId?: string
}

/** Merge overlapping/adjacent kept ranges; keep any known override id. */
function mergeKeptRanges(ranges: KeptRange[]): KeptRange[] {
  const sorted = ranges
    .filter((r) => r.sourceEndMs > r.sourceStartMs)
    .slice()
    .sort((a, b) => a.sourceStartMs - b.sourceStartMs)
  const out: KeptRange[] = []
  for (const range of sorted) {
    const last = out[out.length - 1]
    if (last && range.sourceStartMs <= last.sourceEndMs + 50) {
      last.sourceEndMs = Math.max(last.sourceEndMs, range.sourceEndMs)
      last.overrideId = last.overrideId ?? range.overrideId
    } else {
      out.push({ ...range })
    }
  }
  return out
}

export function IntelligentTimeline({
  durationMs,
  outputDurationMs,
  segments,
  decisions,
  playing,
  subscribe,
  onSeekSource,
  onPreviewDecision,
  keptRanges = [],
  onKeepCut,
  onUndoKeep,
}: {
  durationMs: number
  outputDurationMs: number
  segments: TimelineSegment[]
  decisions: EditorDecision[]
  playing: boolean
  subscribe: (listener: (time: PlaybackTime) => void) => () => void
  onSeekSource: (sourceMs: number) => void
  onPreviewDecision: (decision: EditorDecision) => void
  /** Ranges forced to keep; shown dashed, with undo when an id is known. */
  keptRanges?: KeptRange[]
  /** Hover action on a cut: keep it instead of removing it. */
  onKeepCut?: (cut: TimelineCut) => void
  /** Hover action on a kept range: remove it again. */
  onUndoKeep?: (overrideId: string) => void
}) {
  const [zoom, setZoom] = useState(DEFAULT_ZOOM)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [viewLeftRatio, setViewLeftRatio] = useState(0)
  const [viewWidthRatio, setViewWidthRatio] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const mergedKept = useMemo(() => mergeKeptRanges(keptRanges), [keptRanges])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const minimapRef = useRef<HTMLDivElement>(null)
  const minimapPlayheadRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef(zoom)
  const initialZoomDoneRef = useRef(false)
  const followRef = useRef(playing)
  const userScrolledRef = useRef(false)
  const programmaticScrollRef = useRef(false)
  const playheadRatioRef = useRef(0)
  const drawFrameRef = useRef(0)
  const dragMinimapRef = useRef<{
    pointerId: number
    grabOffsetRatio: number
  } | null>(null)

  // Cut columns = gaps actually removed from KEEP (not every raw detection).
  const cuts = useMemo(
    () => effectiveCutsFromSegments(segments, durationMs, decisions),
    [segments, durationMs, decisions]
  )
  const silenceCuts = useMemo(
    () => cuts.filter((c) => c.type === "silence"),
    [cuts]
  )
  const hesitationCuts = useMemo(
    () => cuts.filter((c) => c.type !== "silence"),
    [cuts]
  )
  // One count per cut, under its dominant kind: a filler inside a silence
  // (or any other cut) is not counted on its own.
  const textCounts = useMemo(() => {
    const counts = { filler: 0, repetition: 0, false_start: 0 }
    for (const cut of cuts) {
      if (
        cut.type === "filler" ||
        cut.type === "repetition" ||
        cut.type === "false_start"
      ) {
        counts[cut.type] += 1
      }
    }
    return counts
  }, [cuts])

  const keepMs =
    outputDurationMs > 0
      ? outputDurationMs
      : segments.reduce(
          (sum, s) => sum + Math.max(0, s.outputEndMs - s.outputStartMs),
          0
        )
  const silenceMs = sumMs(silenceCuts)
  const hesitationMs = sumMs(hesitationCuts)
  const removedMs = silenceMs + hesitationMs

  const pxPerSecond =
    durationMs > 0 && viewportWidth > 0
      ? (viewportWidth * zoom * 1000) / durationMs
      : 0
  const showBadges = pxPerSecond >= BADGE_MIN_PX_PER_SECOND

  // Canvas reads the latest data through refs so a pending frame never
  // draws stale cuts.
  const sortedSegments = useMemo(
    () => segments.slice().sort((a, b) => a.sourceStartMs - b.sourceStartMs),
    [segments]
  )
  const drawInputRef = useRef({ durationMs, cuts, segments: sortedSegments })
  useEffect(() => {
    drawInputRef.current = { durationMs, cuts, segments: sortedSegments }
  }, [durationMs, cuts, sortedSegments])

  // The canvas lives inside the scrolled track, so the browser moves it
  // together with badges/cuts (no lag). It covers the visible window plus
  // one viewport each side and is redrawn only near the buffer's edges.
  const drawnRef = useRef<{
    origin: number
    width: number
    trackWidth: number
  } | null>(null)

  const scheduleDraw = useCallback(() => {
    if (drawFrameRef.current) return
    drawFrameRef.current = requestAnimationFrame(() => {
      drawFrameRef.current = 0
      const canvas = canvasRef.current
      const viewport = viewportRef.current
      const track = trackRef.current
      if (!canvas || !viewport || !track) return
      const view = viewport.clientWidth
      const trackWidth = track.offsetWidth
      const origin = Math.max(
        0,
        Math.min(viewport.scrollLeft - view, trackWidth - view * 3)
      )
      const width = Math.max(1, Math.min(trackWidth - origin, view * 3))
      canvas.style.left = `${origin}px`
      drawnRef.current = { origin, width, trackWidth }
      drawTrack(canvas, {
        originX: origin,
        trackWidth,
        width,
        ...drawInputRef.current,
      })
    })
  }, [])

  /** Redraw only when the visible window nears the drawn buffer's edge. */
  const drawIfNeeded = useCallback(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    const drawn = drawnRef.current
    if (!viewport || !track) return
    const left = viewport.scrollLeft
    const view = viewport.clientWidth
    const margin = view * 0.25
    const drawnEnd = drawn ? drawn.origin + drawn.width : 0
    if (
      !drawn ||
      drawn.trackWidth !== track.offsetWidth ||
      (drawn.origin > 0 && left - drawn.origin < margin) ||
      (drawnEnd < drawn.trackWidth && drawnEnd - (left + view) < margin)
    ) {
      scheduleDraw()
    }
  }, [scheduleDraw])

  useEffect(() => {
    scheduleDraw()
  }, [scheduleDraw, zoom, viewportWidth, durationMs, cuts, sortedSegments])

  // Theme switch (next-themes toggles `.dark` on <html>) → repaint canvas.
  useEffect(() => {
    const observer = new MutationObserver(scheduleDraw)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style"],
    })
    return () => observer.disconnect()
  }, [scheduleDraw])

  useEffect(
    () => () => {
      cancelAnimationFrame(drawFrameRef.current)
      drawFrameRef.current = 0
    },
    []
  )

  const syncViewportWindow = useCallback(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track || track.offsetWidth <= 0) return
    const widthRatio = Math.min(1, viewport.clientWidth / track.offsetWidth)
    const leftRatio = Math.min(
      1 - widthRatio,
      Math.max(0, viewport.scrollLeft / track.offsetWidth)
    )
    setViewWidthRatio(widthRatio)
    setViewLeftRatio(leftRatio)
  }, [])

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    followRef.current = playing
    if (playing) userScrolledRef.current = false
  }, [playing])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const update = () => {
      const width = viewport.clientWidth
      setViewportWidth(width)
      if (!initialZoomDoneRef.current && width > 0 && durationMs > 0) {
        initialZoomDoneRef.current = true
        const next = clampZoom(
          ((durationMs / 1000) * DEFAULT_PX_PER_SECOND) / width
        )
        zoomRef.current = next
        setZoom(next)
      }
      syncViewportWindow()
      scheduleDraw()
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [durationMs, scheduleDraw, syncViewportWindow])

  useEffect(() => {
    requestAnimationFrame(syncViewportWindow)
  }, [zoom, durationMs, syncViewportWindow])

  const scrollPlayheadIntoView = useCallback(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track) return
    const x = playheadRatioRef.current * track.offsetWidth
    programmaticScrollRef.current = true
    viewport.scrollLeft = Math.max(0, x - viewport.clientWidth * 0.3)
    syncViewportWindow()
    drawIfNeeded()
    requestAnimationFrame(() => {
      programmaticScrollRef.current = false
    })
  }, [drawIfNeeded, syncViewportWindow])

  useEffect(() => {
    return subscribe(({ sourceMs }) => {
      const playhead = playheadRef.current
      const viewport = viewportRef.current
      const track = trackRef.current
      if (!playhead || !viewport || !track || durationMs <= 0) return

      const ratio = Math.min(1, Math.max(0, sourceMs / durationMs))
      playheadRatioRef.current = ratio
      playhead.style.left = `${ratio * 100}%`
      if (minimapPlayheadRef.current) {
        minimapPlayheadRef.current.style.left = `${ratio * 100}%`
      }

      if (
        !followRef.current ||
        userScrolledRef.current ||
        zoomRef.current <= MIN_ZOOM
      ) {
        return
      }

      const x = ratio * track.offsetWidth
      const viewLeft = viewport.scrollLeft
      const viewWidth = viewport.clientWidth
      const edge = viewWidth * 0.15
      if (x < viewLeft + edge || x > viewLeft + viewWidth - edge) {
        scrollPlayheadIntoView()
      }
    })
  }, [durationMs, subscribe, scrollPlayheadIntoView])

  const ratioFromPointer = useCallback((clientX: number) => {
    const track = trackRef.current
    if (!track) return 0
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  }, [])

  const applyZoom = useCallback(
    (clientX: number, nextZoom: number) => {
      const sourceRatio = ratioFromPointer(clientX)
      const viewport = viewportRef.current
      const pointerX = viewport
        ? clientX - viewport.getBoundingClientRect().left
        : 0
      zoomRef.current = nextZoom
      setZoom(nextZoom)
      requestAnimationFrame(() => {
        const current = viewportRef.current
        const track = trackRef.current
        if (!current || !track) return
        programmaticScrollRef.current = true
        current.scrollLeft = sourceRatio * track.offsetWidth - pointerX
        syncViewportWindow()
        scheduleDraw()
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false
        })
      })
    },
    [ratioFromPointer, scheduleDraw, syncViewportWindow]
  )

  function zoomAroundCenter(nextZoom: number) {
    const viewport = viewportRef.current
    if (!viewport) return
    const rect = viewport.getBoundingClientRect()
    applyZoom(rect.left + rect.width / 2, clampZoom(nextZoom))
  }

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      if (event.shiftKey) return
      if (!event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        return
      }
      event.preventDefault()
      applyZoom(
        event.clientX,
        clampZoom(zoomRef.current * Math.exp(-event.deltaY * 0.0022))
      )
    }
    viewport.addEventListener("wheel", onWheel, { passive: false })
    return () => viewport.removeEventListener("wheel", onWheel)
  }, [applyZoom])

  function scrollToViewLeft(leftRatio: number) {
    const viewport = viewportRef.current
    const track = trackRef.current
    if (!viewport || !track || track.offsetWidth <= 0) return
    const widthRatio = Math.min(1, viewport.clientWidth / track.offsetWidth)
    const clamped = Math.min(1 - widthRatio, Math.max(0, leftRatio))
    programmaticScrollRef.current = true
    userScrolledRef.current = true
    viewport.scrollLeft = clamped * track.offsetWidth
    setViewLeftRatio(clamped)
    setViewWidthRatio(widthRatio)
    drawIfNeeded()
    requestAnimationFrame(() => {
      programmaticScrollRef.current = false
    })
  }

  function minimapRatioFromClientX(clientX: number) {
    const minimap = minimapRef.current
    if (!minimap) return 0
    const rect = minimap.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  }

  function onMinimapPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault()
    const ratio = minimapRatioFromClientX(event.clientX)
    const inWindow =
      ratio >= viewLeftRatio && ratio <= viewLeftRatio + viewWidthRatio
    if (inWindow) {
      dragMinimapRef.current = {
        pointerId: event.pointerId,
        grabOffsetRatio: ratio - viewLeftRatio,
      }
    } else {
      scrollToViewLeft(ratio - viewWidthRatio / 2)
      dragMinimapRef.current = {
        pointerId: event.pointerId,
        grabOffsetRatio: viewWidthRatio / 2,
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onMinimapPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragMinimapRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    scrollToViewLeft(
      minimapRatioFromClientX(event.clientX) - drag.grabOffsetRatio
    )
  }

  function onMinimapPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragMinimapRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragMinimapRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="w-full overflow-hidden rounded-xl border"
      style={{
        background: COLORS.bg,
        borderColor: COLORS.border,
        color: COLORS.fg,
      }}
    >
      {/* Header: legend · cut summary · view controls */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pt-[5px] pb-7">
        <div className="flex h-7 flex-wrap items-center gap-x-3">
          <Legend
            swatch={{ background: COLORS.orange }}
            label="Gardé"
            value={formatClock(keepMs)}
          />
          <Legend
            swatch={{ background: HATCH_CSS }}
            label="Silences"
            value={formatClock(silenceMs)}
          />
          <Legend
            swatch={{
              background: HATCH_CSS,
              boxShadow: `inset 0 1.5px 0 ${COLORS.orange}`,
            }}
            label="Hésitations"
            value={formatFrSeconds(hesitationMs)}
          />
        </div>

        <div className="flex min-w-0 flex-1 justify-center">
          <div
            className="flex h-[26px] items-center gap-2.5 rounded-full border pr-4 pl-3 text-sm whitespace-nowrap"
            style={{
              background: COLORS.surface,
              borderColor: COLORS.surfaceBorder,
            }}
          >
            <Scissors
              className="size-[13px] shrink-0"
              strokeWidth={1.75}
              style={{ color: COLORS.label }}
            />
            <span style={{ color: COLORS.fg }}>
              {[
                plural(silenceCuts.length, "silence", "silences"),
                plural(textCounts.filler, "hésitation", "hésitations"),
                plural(textCounts.repetition, "répétition", "répétitions"),
                plural(textCounts.false_start, "faux départ", "faux départs"),
              ].join(" · ")}
            </span>
            <span
              className="font-semibold tabular-nums"
              style={{ color: COLORS.orangeText }}
            >
              {`−${formatClock(removedMs)}`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <IconButton
            icon={ZoomOut}
            label="Dézoomer"
            onClick={() => zoomAroundCenter(zoomRef.current / ZOOM_STEP)}
          />
          <IconButton
            icon={ZoomIn}
            label="Zoomer"
            onClick={() => zoomAroundCenter(zoomRef.current * ZOOM_STEP)}
          />
          <IconButton
            icon={Maximize}
            label="Vue d'ensemble"
            onClick={() => zoomAroundCenter(MIN_ZOOM)}
          />
          <IconButton
            icon={LocateFixed}
            label="Aller à la tête de lecture"
            onClick={() => {
              userScrolledRef.current = false
              scrollPlayheadIntoView()
            }}
          />
        </div>
      </div>

      {/* Ruler + waveform: canvas draws the visible window, DOM handles hits */}
      <div className="relative mx-5">
        <div
          className="pointer-events-none absolute inset-x-0"
          style={{
            top: PANEL_TOP,
            height: PANEL_H,
            borderRadius: PANEL_RADIUS,
            background: COLORS.panel,
          }}
          aria-hidden
        />
        <div
          ref={viewportRef}
          className="relative overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={() => {
            if (!programmaticScrollRef.current) userScrolledRef.current = true
            syncViewportWindow()
            drawIfNeeded()
          }}
        >
          <div
            ref={trackRef}
            className="relative cursor-crosshair"
            style={{
              width: `${zoom * 100}%`,
              minWidth: "100%",
              height: TRACK_H,
            }}
            onClick={(event) => {
              if (durationMs <= 0) return
              onSeekSource(ratioFromPointer(event.clientX) * durationMs)
            }}
          >
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute top-0"
              style={{ height: TRACK_H, left: 0 }}
              aria-hidden
            />
            {cuts.map((cut) => {
              const cutMs = cut.sourceEndMs - cut.sourceStartMs
              const active = selectedId === cut.id
              const silence = cut.type === "silence"
              const badge = showBadges && cutMs >= BADGE_MIN_MS
              return (
                <div
                  key={cut.id}
                  className="group/cut absolute z-[2] focus-within:z-30 hover:z-30"
                  style={{
                    top: BADGE_TOP,
                    height: TRACK_H - BADGE_TOP,
                    ...sourceSpan(
                      cut.sourceStartMs,
                      cut.sourceEndMs,
                      durationMs
                    ),
                    minWidth: 2,
                  }}
                  onClick={(event) => event.stopPropagation()}
                >
                  <button
                    type="button"
                    aria-label={`${cut.label} ${formatCutBadge(cutMs)}`}
                    className="absolute inset-0 outline-none"
                    onClick={(event) => {
                      event.stopPropagation()
                      setSelectedId(cut.id)
                      if (cut.preview) onPreviewDecision(cut.preview)
                      else onSeekSource(cut.sourceStartMs)
                    }}
                  >
                    {badge ? (
                      <span
                        className={cn(
                          "absolute top-0 left-1/2 -translate-x-1/2 rounded-full px-1.5 text-[11px] font-bold whitespace-nowrap tabular-nums",
                          active && "ring-1 ring-(--tl-fg)"
                        )}
                        style={{
                          height: BADGE_H,
                          lineHeight: `${BADGE_H}px`,
                          background: silence ? COLORS.hatch : COLORS.orange,
                          color: silence ? COLORS.label : COLORS.badgeText,
                        }}
                      >
                        {formatCutBadge(cutMs)}
                      </span>
                    ) : silence ? (
                      <span
                        className={cn(
                          "absolute inset-x-0 top-0.5",
                          active && "ring-1 ring-(--tl-fg)"
                        )}
                        style={{
                          height: BADGE_H - 2,
                          background: COLORS.hatch,
                        }}
                      />
                    ) : null}
                    {!silence ? (
                      <span
                        className={cn(
                          "absolute inset-x-0",
                          active && !badge && "ring-1 ring-(--tl-fg)"
                        )}
                        style={{
                          top: PANEL_TOP - BADGE_TOP,
                          height: CAP_H,
                          background: COLORS.orange,
                        }}
                      />
                    ) : null}
                  </button>
                  {onKeepCut ? (
                    <HoverCard top={PANEL_TOP - BADGE_TOP + 10}>
                      <span style={{ color: COLORS.label }}>
                        {cut.label} ·{" "}
                        <span
                          className="font-semibold tabular-nums"
                          style={{ color: COLORS.fg }}
                        >
                          {formatCutBadge(cutMs)}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium"
                        style={{
                          background: COLORS.orange,
                          color: COLORS.badgeText,
                        }}
                        onClick={() =>
                          onKeepCut({
                            id: cut.id,
                            type: cut.type,
                            label: cut.label,
                            sourceStartMs: cut.sourceStartMs,
                            sourceEndMs: cut.sourceEndMs,
                          })
                        }
                      >
                        <RotateCcw className="size-3" />
                        Garder
                      </button>
                    </HoverCard>
                  ) : null}
                </div>
              )
            })}

            {/* Ranges the user chose to keep */}
            {mergedKept.map((range) => (
              <div
                key={`kept-${range.sourceStartMs}-${range.sourceEndMs}`}
                className="group/cut absolute z-[2] focus-within:z-30 hover:z-30"
                style={{
                  top: PANEL_TOP,
                  height: PANEL_H,
                  ...sourceSpan(
                    range.sourceStartMs,
                    range.sourceEndMs,
                    durationMs
                  ),
                  minWidth: 2,
                }}
              >
                <div
                  className="absolute inset-0 rounded-sm border border-dashed"
                  style={{ borderColor: COLORS.orange }}
                />
                <HoverCard top={10}>
                  <span style={{ color: COLORS.label }}>
                    Gardé ·{" "}
                    <span
                      className="font-semibold tabular-nums"
                      style={{ color: COLORS.fg }}
                    >
                      {formatFrSeconds(range.sourceEndMs - range.sourceStartMs)}
                    </span>
                  </span>
                  {range.overrideId && onUndoKeep ? (
                    <button
                      type="button"
                      className="flex h-6 items-center gap-1.5 rounded-full border px-2.5 font-medium"
                      style={{
                        borderColor: COLORS.surfaceBorder,
                        color: COLORS.fg,
                      }}
                      onClick={() => onUndoKeep(range.overrideId as string)}
                    >
                      <Scissors className="size-3" />
                      Couper à nouveau
                    </button>
                  ) : null}
                </HoverCard>
              </div>
            ))}

            <div
              ref={playheadRef}
              className="pointer-events-none absolute bottom-0 z-10 w-0.5 -translate-x-1/2 bg-(--tl-playhead)"
              style={{
                top: RULER_H,
                left: 0,
              }}
            />
          </div>
        </div>
      </div>

      {/* Minimap: whole video, cut marks, draggable view window */}
      <div className="px-5 pt-2 pb-3">
        <div
          ref={minimapRef}
          className="relative h-[18px] cursor-grab overflow-hidden rounded-[3px] active:cursor-grabbing"
          style={{
            background: `linear-gradient(180deg, #f85f39, #ec5a36)`,
          }}
          onPointerDown={onMinimapPointerDown}
          onPointerMove={onMinimapPointerMove}
          onPointerUp={onMinimapPointerUp}
          onPointerCancel={onMinimapPointerUp}
        >
          {cuts.map((cut) => (
            <div
              key={`mm-${cut.id}`}
              className="absolute inset-y-0"
              style={{
                left: `${(cut.sourceStartMs / durationMs) * 100}%`,
                width: `${((cut.sourceEndMs - cut.sourceStartMs) / durationMs) * 100}%`,
                minWidth: 1,
                background: COLORS.hatch,
                opacity: 0.85,
              }}
            />
          ))}
          <div
            ref={minimapPlayheadRef}
            className="pointer-events-none absolute inset-y-0 w-px bg-white"
            style={{ left: 0 }}
          />
          {/* Dim what's outside the visible window so the window stands out */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 bg-black/30"
            style={{ width: `${viewLeftRatio * 100}%` }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 right-0 bg-black/30"
            style={{
              width: `${Math.max(0, 1 - viewLeftRatio - viewWidthRatio) * 100}%`,
            }}
          />
          <div
            className="pointer-events-none absolute inset-y-0 rounded-[3px] border-2 border-white bg-white/35 shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_1px_4px_rgba(0,0,0,0.3)]"
            style={{
              left: `${viewLeftRatio * 100}%`,
              width: `${Math.max(viewWidthRatio * 100, 2)}%`,
              minWidth: 12,
            }}
          />
        </div>
      </div>
    </div>
  )
}

/** Small action card shown while hovering a cut / kept range. */
function HoverCard({ top, children }: { top: number; children: ReactNode }) {
  return (
    <div
      className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-lg border px-3 py-2 text-xs whitespace-nowrap opacity-0 shadow-md transition-opacity group-focus-within/cut:pointer-events-auto group-focus-within/cut:opacity-100 group-hover/cut:pointer-events-auto group-hover/cut:opacity-100"
      style={{
        top,
        background: COLORS.surface,
        borderColor: COLORS.surfaceBorder,
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  )
}

function Legend({
  swatch,
  label,
  value,
}: {
  swatch: CSSProperties
  label: string
  value: string
}) {
  return (
    <div className="flex items-center gap-1.5 text-sm whitespace-nowrap">
      <span className="size-2.5 shrink-0 rounded-[2px]" style={swatch} />
      <span style={{ color: COLORS.label }}>{label}</span>
      <span className="font-semibold tabular-nums" style={{ color: COLORS.fg }}>
        {value}
      </span>
    </div>
  )
}

function IconButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-7 items-center justify-center rounded-full border transition-colors hover:brightness-125"
      style={{
        background: COLORS.surface,
        borderColor: COLORS.surfaceBorder,
        color: COLORS.icon,
      }}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </button>
  )
}
