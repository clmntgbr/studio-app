"use client"

import { SynthWaveform } from "@/components/editor/factory/synth-waveform"
import type { PlaybackTime } from "@/lib/editor/use-timeline-player"
import type { EditorDecision } from "@/lib/editor/types"
import type { TimelineSegment } from "@/lib/timeline/types"
import { cn } from "@/lib/utils"
import { Pause, Play } from "lucide-react"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react"

const MIN_ZOOM = 1
const MAX_ZOOM = 80
const DEFAULT_ZOOM = 12

const ORANGE = "#ff6b35"
const ORANGE_SELECTED = "#c44a1f"
const ORANGE_SOFT = "#ff8f66"
const BG = "#121212"
const MUTED = "#8a8a8a"
const LINE = "#2a2a2a"
const WAVE_BG = "#161616"

const TICK_STEPS_MS = [
  1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000,
]

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function sourceSpan(startMs: number, endMs: number, durationMs: number) {
  return {
    left: `${(startMs / durationMs) * 100}%`,
    width: `${Math.max(0.06, ((endMs - startMs) / durationMs) * 100)}%`,
  }
}

function tickStepMs(durationMs: number, zoom: number, viewportWidth: number) {
  if (durationMs <= 0 || viewportWidth <= 0 || zoom <= 0) return 10_000
  const pxPerMs = (viewportWidth * zoom) / durationMs
  const target = 56 / pxPerMs
  return (
    TICK_STEPS_MS.find((step) => step >= target) ??
    TICK_STEPS_MS[TICK_STEPS_MS.length - 1]
  )
}

function timeTicks(durationMs: number, stepMs: number) {
  if (durationMs <= 0 || stepMs <= 0) return []
  const ticks: number[] = []
  for (let ms = 0; ms <= durationMs; ms += stepMs) ticks.push(ms)
  return ticks
}

function sumMs(items: { sourceStartMs: number; sourceEndMs: number }[]) {
  return items.reduce(
    (sum, item) => sum + Math.max(0, item.sourceEndMs - item.sourceStartMs),
    0
  )
}

/** `00:00` / `26:47` — always pad minutes. */
function formatClockPad(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
}

/** French units: `21,4 s` / `0 s`. */
function formatFrSeconds(ms: number) {
  const s = Math.max(0, ms) / 1000
  const rounded = Math.round(s * 10) / 10
  if (rounded < 60) {
    const text =
      rounded % 1 === 0
        ? String(Math.round(rounded))
        : rounded.toFixed(1).replace(".", ",")
    return `${text} s`
  }
  return formatClockPad(ms)
}

/** Cut badges: `-1,1 s`. */
function formatCutBadge(ms: number) {
  const s = Math.max(0, ms) / 1000
  const rounded = Math.round(s * 10) / 10
  const text =
    rounded % 1 === 0
      ? String(Math.round(rounded))
      : rounded.toFixed(1).replace(".", ",")
  return `-${text} s`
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

  return gaps.map((gap, index) => {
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
      hesitationScore > silenceScore
        ? (best?.type ?? "filler")
        : "silence"
    return {
      id: best?.id ?? `gap-${index}-${gap.start}`,
      type,
      label: cutKindLabel(type),
      sourceStartMs: gap.start,
      sourceEndMs: gap.end,
      preview: best,
    }
  })
}

export function IntelligentTimeline({
  durationMs,
  outputDurationMs,
  segments,
  decisions,
  playing,
  subscribe,
  onSeekSource,
  onSeekOutput,
  onTogglePlayback,
  onPreviewDecision,
}: {
  durationMs: number
  outputDurationMs: number
  segments: TimelineSegment[]
  decisions: EditorDecision[]
  playing: boolean
  subscribe: (listener: (time: PlaybackTime) => void) => () => void
  onSeekSource: (sourceMs: number) => void
  onSeekOutput: (outputMs: number) => void
  onTogglePlayback: () => void
  onPreviewDecision: (decision: EditorDecision) => void
}) {
  const [zoom, setZoom] = useState(DEFAULT_ZOOM)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [viewLeftRatio, setViewLeftRatio] = useState(0)
  const [viewWidthRatio, setViewWidthRatio] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [clockLabel, setClockLabel] = useState("00:00 / 00:00")
  const [progressRatio, setProgressRatio] = useState(0)

  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const minimapRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef(zoom)
  const followRef = useRef(playing)
  const userScrolledRef = useRef(false)
  const programmaticScrollRef = useRef(false)
  const playheadRatioRef = useRef(0)
  const dragMinimapRef = useRef<{
    pointerId: number
    mode: "window" | "seek"
    grabOffsetRatio: number
  } | null>(null)

  // Orange blocks = gaps actually removed from KEEP (not every raw detection).
  // With cutContext, thousands of detections can collapse into a few real cuts.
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

  const keepMs =
    outputDurationMs > 0
      ? outputDurationMs
      : segments.reduce(
          (sum, s) => sum + Math.max(0, s.outputEndMs - s.outputStartMs),
          0
        )
  const silenceMs = sumMs(silenceCuts)
  const hesitationMs = sumMs(hesitationCuts)
  const clockTotalMs = keepMs > 0 ? keepMs : durationMs

  const stepMs = tickStepMs(durationMs, zoom, viewportWidth)
  const ticks = timeTicks(durationMs, stepMs)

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
    setClockLabel(`00:00 / ${formatClockPad(clockTotalMs)}`)
  }, [clockTotalMs])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const update = () => {
      setViewportWidth(viewport.clientWidth)
      syncViewportWindow()
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [syncViewportWindow])

  useEffect(() => {
    requestAnimationFrame(syncViewportWindow)
  }, [zoom, durationMs, syncViewportWindow])

  useEffect(() => {
    return subscribe(({ sourceMs, outputMs }) => {
      const playhead = playheadRef.current
      const viewport = viewportRef.current
      const track = trackRef.current
      if (!playhead || !viewport || !track || durationMs <= 0) return

      const ratio = Math.min(1, Math.max(0, sourceMs / durationMs))
      playheadRatioRef.current = ratio
      playhead.style.left = `${ratio * 100}%`

      const total = clockTotalMs > 0 ? clockTotalMs : durationMs
      const current = keepMs > 0 ? outputMs : sourceMs
      setClockLabel(`${formatClockPad(current)} / ${formatClockPad(total)}`)
      setProgressRatio(total > 0 ? Math.min(1, current / total) : 0)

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
        programmaticScrollRef.current = true
        viewport.scrollLeft = Math.max(0, x - viewWidth * 0.3)
        syncViewportWindow()
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false
        })
      }
    })
  }, [clockTotalMs, durationMs, keepMs, subscribe, syncViewportWindow])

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
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false
        })
      })
    },
    [ratioFromPointer, syncViewportWindow]
  )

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
        mode: "window",
        grabOffsetRatio: ratio - viewLeftRatio,
      }
    } else {
      const nextLeft = Math.min(
        1 - viewWidthRatio,
        Math.max(0, ratio - viewWidthRatio / 2)
      )
      scrollToViewLeft(nextLeft)
      dragMinimapRef.current = {
        pointerId: event.pointerId,
        mode: "window",
        grabOffsetRatio: viewWidthRatio / 2,
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function onMinimapPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragMinimapRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const ratio = minimapRatioFromClientX(event.clientX)
    scrollToViewLeft(ratio - drag.grabOffsetRatio)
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
      className="w-full overflow-hidden rounded-xl"
      style={{ background: BG, color: "#fff" }}
    >
      {/* Transport */}
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-2">
        <button
          type="button"
          aria-label={playing ? "Pause" : "Play"}
          onClick={onTogglePlayback}
          className="flex size-10 shrink-0 items-center justify-center rounded-full"
          style={{ background: ORANGE }}
        >
          {playing ? (
            <Pause className="size-4 fill-white text-white" />
          ) : (
            <Play className="size-4 fill-white text-white pl-0.5" />
          )}
        </button>
        <span className="shrink-0 text-[15px] tabular-nums tracking-tight text-white">
          {clockLabel}
        </span>
        <div
          className="relative h-[3px] min-w-0 flex-1 cursor-pointer rounded-full"
          style={{ background: "#2e2e2e" }}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            if (rect.width <= 0 || clockTotalMs <= 0) return
            const ratio = Math.min(
              1,
              Math.max(0, (event.clientX - rect.left) / rect.width)
            )
            onSeekOutput(ratio * clockTotalMs)
          }}
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `${progressRatio * 100}%`,
              background: "#3a3a3a",
            }}
          />
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-6 px-4 pb-3 pt-1">
        <Legend swatch={ORANGE} label="Garder" value={formatClockPad(keepMs)} />
        <Legend
          swatch="#5a5a5a"
          label="Silences"
          value={formatClockPad(silenceMs)}
        />
        <Legend
          swatch={ORANGE_SOFT}
          label="Hésitations"
          value={formatFrSeconds(hesitationMs)}
        />
      </div>

      {/* Waveform + orange silence blocks */}
      <div
        ref={viewportRef}
        className="overflow-x-auto overscroll-x-contain"
        style={{ background: WAVE_BG }}
        onScroll={() => {
          if (!programmaticScrollRef.current) userScrolledRef.current = true
          syncViewportWindow()
        }}
      >
        <div
          ref={trackRef}
          className="relative h-[168px] cursor-crosshair"
          style={{ width: `${zoom * 100}%`, minWidth: "100%" }}
          onClick={(event) => {
            if (durationMs <= 0) return
            onSeekSource(ratioFromPointer(event.clientX) * durationMs)
          }}
        >
          {/* Ruler */}
          <div className="relative z-[1] h-7 border-b border-white/5 px-1">
            {ticks.map((ms) => (
              <span
                key={ms}
                className={cn(
                  "absolute top-1.5 text-[11px] tabular-nums",
                  ms > 0 && ms < durationMs && "-translate-x-1/2"
                )}
                style={{ left: `${(ms / durationMs) * 100}%`, color: MUTED }}
              >
                {formatClockPad(ms)}
              </span>
            ))}
          </div>

          {/* Grey waveform */}
          <div className="absolute inset-x-0 top-7 bottom-0">
            <SynthWaveform
              durationMs={durationMs}
              segments={segments}
              variant="cutflow"
              className="absolute inset-0 size-full"
            />
          </div>

          {/* Orange cut blocks = real KEEP gaps (not every ffmpeg hit) */}
          {cuts.map((cut) => {
            const cutMs = cut.sourceEndMs - cut.sourceStartMs
            const active = selectedId === cut.id
            return (
              <button
                key={cut.id}
                type="button"
                className="absolute z-[2] flex items-start justify-center overflow-visible rounded-sm outline-none"
                style={{
                  top: 32,
                  height: 36,
                  ...sourceSpan(cut.sourceStartMs, cut.sourceEndMs, durationMs),
                  background: active ? ORANGE_SELECTED : ORANGE,
                  minWidth: 4,
                }}
                onClick={(event) => {
                  event.stopPropagation()
                  setSelectedId(cut.id)
                  if (cut.preview) onPreviewDecision(cut.preview)
                  else onSeekSource(cut.sourceStartMs)
                }}
              >
                {cutMs >= 180 ? (
                  <span className="mt-2 px-0.5 text-[11px] font-semibold leading-none whitespace-nowrap text-white tabular-nums">
                    {formatCutBadge(cutMs)}
                  </span>
                ) : null}
                {active ? (
                  <span
                    className="absolute top-full left-1/2 z-[4] mt-1.5 -translate-x-1/2 rounded px-2 py-1 text-[11px] whitespace-nowrap shadow-lg"
                    style={{ background: "#1e1e1e", color: "#eee" }}
                  >
                    {cut.label}
                  </span>
                ) : null}
              </button>
            )
          })}

          {/* Orange playhead */}
          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-7 bottom-0 z-10 w-px -translate-x-1/2"
            style={{
              left: `${playheadRatioRef.current * 100}%`,
              background: ORANGE,
            }}
          />
        </div>
      </div>

      {/* Minimap — grey window, orange cut ticks */}
      <div className="px-3 py-3">
        <div
          ref={minimapRef}
          className="relative h-8 cursor-grab overflow-hidden rounded-md active:cursor-grabbing"
          style={{ background: "#0c0c0c", border: `1px solid ${LINE}` }}
          onPointerDown={onMinimapPointerDown}
          onPointerMove={onMinimapPointerMove}
          onPointerUp={onMinimapPointerUp}
          onPointerCancel={onMinimapPointerUp}
        >
          {cuts.map((cut) => (
            <div
              key={`mm-${cut.id}`}
              className="absolute top-1 bottom-1 rounded-[1px]"
              style={{
                ...sourceSpan(cut.sourceStartMs, cut.sourceEndMs, durationMs),
                background: ORANGE,
                minWidth: 2,
              }}
            />
          ))}
          <div
            className="pointer-events-none absolute inset-y-0.5 rounded"
            style={{
              left: `${viewLeftRatio * 100}%`,
              width: `${Math.max(viewWidthRatio * 100, 2)}%`,
              background: "rgba(120,120,120,0.28)",
              boxShadow: "inset 0 0 0 1px rgba(180,180,180,0.45)",
            }}
          />
        </div>
      </div>
    </div>
  )
}

function Legend({
  swatch,
  label,
  value,
}: {
  swatch: string
  label: string
  value: string
}) {
  return (
    <div className="flex items-center gap-2 text-[13px]">
      <span
        className="size-2.5 shrink-0 rounded-[2px]"
        style={{ background: swatch }}
      />
      <span style={{ color: MUTED }}>{label}</span>
      <span className="font-medium text-white tabular-nums">{value}</span>
    </div>
  )
}
