"use client"

import { Button } from "@/components/ui/button"
import { formatClock } from "@/lib/editor/timeline-mapper"
import type { PlaybackTime } from "@/lib/editor/use-timeline-player"
import type { EditorDecision } from "@/lib/editor/types"
import type { TimelineSegment } from "@/lib/timeline/types"
import { cn } from "@/lib/utils"
import {
  AudioLines,
  Clapperboard,
  Layers,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

const MIN_ZOOM = 1
const MAX_ZOOM = 48

const TICK_STEPS_MS = [
  1_000, 2_000, 5_000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000,
]

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function sourceSpan(startMs: number, endMs: number, durationMs: number) {
  return {
    left: `${(startMs / durationMs) * 100}%`,
    width: `${Math.max(0.2, ((endMs - startMs) / durationMs) * 100)}%`,
  }
}

function tickStepMs(durationMs: number, zoom: number, viewportWidth: number) {
  if (durationMs <= 0 || viewportWidth <= 0 || zoom <= 0) return 30_000
  const pxPerMs = (viewportWidth * zoom) / durationMs
  const target = 80 / pxPerMs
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

function decisionChipClass(decision: EditorDecision) {
  if (decision.effectiveAction === "keep") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800"
  }
  switch (decision.type) {
    case "silence":
      return "border-emerald-200 bg-emerald-100 text-emerald-900"
    case "filler":
      return "border-orange-200 bg-orange-100 text-orange-900"
    case "repetition":
    case "false_start":
      return "border-sky-200 bg-sky-100 text-sky-900"
    default:
      return "border-orange-200 bg-orange-100 text-orange-900"
  }
}

export function IntelligentTimeline({
  durationMs,
  segments,
  decisions,
  playing,
  subscribe,
  onSeekSource,
  onPreviewDecision,
}: {
  durationMs: number
  segments: TimelineSegment[]
  decisions: EditorDecision[]
  playing: boolean
  subscribe: (listener: (time: PlaybackTime) => void) => () => void
  onSeekSource: (sourceMs: number) => void
  onPreviewDecision: (decision: EditorDecision) => void
}) {
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [viewportWidth, setViewportWidth] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [playheadLabel, setPlayheadLabel] = useState("0:00")

  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef(zoom)
  const followRef = useRef(playing)
  const userScrolledRef = useRef(false)
  const programmaticScrollRef = useRef(false)
  const scrollLeftRef = useRef(0)
  const playheadRatioRef = useRef(0)

  const removed = useMemo(
    () => decisions.filter((d) => d.effectiveAction !== "keep"),
    [decisions]
  )
  const silences = useMemo(
    () => removed.filter((d) => d.type === "silence"),
    [removed]
  )
  const fillers = useMemo(
    () => removed.filter((d) => d.type === "filler"),
    [removed]
  )
  const repetitions = useMemo(
    () =>
      removed.filter(
        (d) => d.type === "repetition" || d.type === "false_start"
      ),
    [removed]
  )
  const detectionUpper = silences
  const detectionLower = useMemo(
    () => [...fillers, ...repetitions],
    [fillers, repetitions]
  )

  const stepMs = tickStepMs(durationMs, zoom, viewportWidth)
  const ticks = timeTicks(durationMs, stepMs)
  const zoomPercent = Math.round(zoom * 100)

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
    const update = () => setViewportWidth(viewport.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    return subscribe(({ sourceMs }) => {
      const playhead = playheadRef.current
      const viewport = viewportRef.current
      const track = trackRef.current
      if (!playhead || !viewport || !track || durationMs <= 0) return

      const ratio = Math.min(1, Math.max(0, sourceMs / durationMs))
      playheadRatioRef.current = ratio
      playhead.style.left = `${ratio * 100}%`
      setPlayheadLabel(formatClock(sourceMs))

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
      const edge = viewWidth * 0.2
      if (x < viewLeft + edge || x > viewLeft + viewWidth - edge) {
        programmaticScrollRef.current = true
        viewport.scrollLeft = Math.max(0, x - viewWidth * 0.35)
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false
        })
      }
    })
  }, [durationMs, subscribe])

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
        requestAnimationFrame(() => {
          programmaticScrollRef.current = false
        })
      })
    },
    [ratioFromPointer]
  )

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        return
      }
      event.preventDefault()
      applyZoom(
        event.clientX,
        clampZoom(zoomRef.current * Math.exp(-event.deltaY * 0.002))
      )
    }
    viewport.addEventListener("wheel", onWheel, { passive: false })
    return () => viewport.removeEventListener("wheel", onWheel)
  }, [applyZoom])

  function zoomAroundCenter(nextZoom: number) {
    const viewport = viewportRef.current
    const center = viewport
      ? viewport.getBoundingClientRect().left + viewport.clientWidth / 2
      : 0
    applyZoom(center, clampZoom(nextZoom))
  }

  function selectDecision(decision: EditorDecision) {
    setSelectedId(decision.id)
    onPreviewDecision(decision)
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-100 px-5 py-4">
        <div>
          <p className="text-[11px] font-medium tracking-wide text-zinc-400 uppercase">
            Smart Timeline
          </p>
          <h2 className="text-base font-semibold text-zinc-900">
            Edit cleanup
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600">
            <LegendDot
              className="bg-emerald-400"
              label={`Silences (${silences.length})`}
            />
            <LegendDot
              className="bg-orange-400"
              label={`Fillers (${fillers.length})`}
            />
            <LegendDot
              className="bg-sky-400"
              label={`Repetitions (${repetitions.length})`}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Zoom out"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => zoomAroundCenter(zoom * 0.5)}
            >
              <ZoomOut className="size-3.5" />
            </Button>
            <div className="flex w-28 items-center gap-2">
              <input
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.5}
                value={zoom}
                aria-label="Zoom"
                className="h-1 w-full cursor-pointer appearance-none rounded-full bg-zinc-200 accent-orange-500"
                onChange={(event) =>
                  zoomAroundCenter(Number(event.target.value))
                }
              />
              <span className="w-10 text-right text-[11px] tabular-nums text-zinc-500">
                {zoomPercent}%
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Zoom in"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => zoomAroundCenter(zoom * 2)}
            >
              <ZoomIn className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>

      <div className="flex gap-0 px-2 py-3 sm:px-4">
        <div className="flex w-28 shrink-0 flex-col gap-2 pt-6 text-[11px] text-zinc-500 sm:w-36">
          <RowLabel icon={<Layers className="size-3.5" />} label="Overview" />
          <RowLabel
            icon={<AudioLines className="size-3.5" />}
            label="Detections"
            tall
          />
          <RowLabel
            icon={<Clapperboard className="size-3.5" />}
            label="Output"
          />
        </div>

        <div
          ref={viewportRef}
          className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain"
          onScroll={() => {
            const viewport = viewportRef.current
            if (viewport) scrollLeftRef.current = viewport.scrollLeft
            if (programmaticScrollRef.current) return
            userScrolledRef.current = true
          }}
        >
          <div
            ref={trackRef}
            className="relative cursor-pointer"
            style={{ width: `${zoom * 100}%`, minWidth: "100%" }}
            onClick={(event) => {
              if (durationMs <= 0) return
              onSeekSource(ratioFromPointer(event.clientX) * durationMs)
            }}
          >
            <div className="relative mb-2 h-5">
              {ticks.map((ms) => (
                <span
                  key={ms}
                  className={cn(
                    "absolute top-0 text-[10px] leading-5 text-zinc-400 tabular-nums",
                    ms > 0 && ms < durationMs && "-translate-x-1/2"
                  )}
                  style={{ left: `${(ms / durationMs) * 100}%` }}
                >
                  {formatClock(ms)}
                </span>
              ))}
            </div>

            <div className="relative mb-2 h-10 overflow-hidden rounded-lg bg-zinc-50 ring-1 ring-zinc-100">
              {segments.map((segment) => (
                <div
                  key={
                    segment.id ??
                    `${segment.segmentIndex}-${segment.sourceStartMs}`
                  }
                  className="absolute inset-y-1.5 rounded-md bg-emerald-200/90"
                  style={sourceSpan(
                    segment.sourceStartMs,
                    segment.sourceEndMs,
                    durationMs
                  )}
                />
              ))}
              {removed.map((decision) => (
                <div
                  key={`overview-${decision.id}`}
                  className={cn(
                    "absolute inset-y-1.5 rounded-md",
                    decision.type === "silence"
                      ? "bg-emerald-100"
                      : "bg-orange-200/90"
                  )}
                  style={sourceSpan(
                    decision.sourceStartMs,
                    decision.sourceEndMs,
                    durationMs
                  )}
                />
              ))}
            </div>

            <div className="relative mb-2 h-[4.5rem] overflow-hidden rounded-lg bg-zinc-50 ring-1 ring-zinc-100">
              <div className="absolute inset-x-0 top-0 h-1/2">
                {detectionUpper.map((decision) => (
                  <DetectionChip
                    key={decision.id}
                    decision={decision}
                    durationMs={durationMs}
                    selected={selectedId === decision.id}
                    onSelect={selectDecision}
                  />
                ))}
              </div>
              <div className="absolute inset-x-0 bottom-0 h-1/2 border-t border-zinc-100">
                {detectionLower.map((decision) => (
                  <DetectionChip
                    key={decision.id}
                    decision={decision}
                    durationMs={durationMs}
                    selected={selectedId === decision.id}
                    onSelect={selectDecision}
                  />
                ))}
              </div>
            </div>

            <div className="relative h-10 overflow-hidden rounded-lg bg-zinc-50 ring-1 ring-zinc-100">
              {segments.map((segment) => (
                <div
                  key={
                    segment.id ??
                    `out-${segment.segmentIndex}-${segment.sourceStartMs}`
                  }
                  className="absolute inset-y-1.5 flex items-center justify-center overflow-hidden rounded-md bg-emerald-200/90 px-2"
                  style={sourceSpan(
                    segment.sourceStartMs,
                    segment.sourceEndMs,
                    durationMs
                  )}
                >
                  {segment.segmentIndex === 0 ? (
                    <span className="truncate text-[10px] font-medium text-emerald-900">
                      Cleaned video
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            <div
              ref={playheadRef}
              className="pointer-events-none absolute top-0 bottom-0 z-20 -translate-x-1/2"
              style={{ left: `${playheadRatioRef.current * 100}%` }}
            >
              <div className="absolute top-0 left-1/2 z-10 -translate-x-1/2 rounded-md bg-orange-500 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums shadow-sm">
                {playheadLabel}
              </div>
              <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-orange-500" />
            </div>
          </div>
        </div>
      </div>

      <p className="border-t border-zinc-100 px-5 py-2.5 text-xs text-zinc-400">
        Click a detection to preview it. Playback skips removed regions from
        your current settings.
      </p>
    </div>
  )
}

function LegendDot({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2 rounded-full", className)} />
      {label}
    </span>
  )
}

function RowLabel({
  icon,
  label,
  tall = false,
}: {
  icon: ReactNode
  label: string
  tall?: boolean
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2",
        tall ? "h-[4.5rem]" : "h-10"
      )}
    >
      <span className="text-zinc-400">{icon}</span>
      <span className="leading-tight">{label}</span>
    </div>
  )
}

function DetectionChip({
  decision,
  durationMs,
  selected,
  onSelect,
}: {
  decision: EditorDecision
  durationMs: number
  selected: boolean
  onSelect: (decision: EditorDecision) => void
}) {
  return (
    <button
      type="button"
      title={decision.label ?? decision.type}
      className={cn(
        "absolute top-1 bottom-1 overflow-hidden rounded-md border px-1.5 text-left text-[10px] font-medium whitespace-nowrap outline-none",
        decisionChipClass(decision),
        selected && "ring-2 ring-orange-400 ring-offset-1"
      )}
      style={sourceSpan(
        decision.sourceStartMs,
        decision.sourceEndMs,
        durationMs
      )}
      onClick={(event) => {
        event.stopPropagation()
        onSelect(decision)
      }}
    >
      {decision.label ?? decision.type}
    </button>
  )
}
