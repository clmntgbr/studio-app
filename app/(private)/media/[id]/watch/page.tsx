"use client"

import {
  VideoPlayer,
  type VideoPlayerRef,
} from "@/components/base/video-player/video-player"
import {
  IntelligentTimeline,
  type KeptRange,
  type TimelineCut,
} from "@/components/editor/intelligent-timeline"
import { MediaSettingsDrawer } from "@/components/media/media-settings-drawer"
import {
  SubtitleOverlay,
  type SubtitleLook,
} from "@/components/media/subtitle-overlay"
import { Button } from "@/components/ui/button"
import { buildEditorDecisions } from "@/lib/editor/decisions"
import { EMPTY_SEGMENTS } from "@/lib/editor/timeline-mapper"
import { useTimelineEvents } from "@/lib/editor/use-timeline-events"
import { useTimelinePlayer } from "@/lib/editor/use-timeline-player"
import {
  useMedia,
  useMediaConfiguration,
  useMediaDetections,
  useMediaOverrides,
  useMediaPlayback,
  useMediaSteps,
  useMediaClips,
  useUpdateClip,
  useUpdateMediaConfiguration,
} from "@/lib/media/hooks"
import {
  createCutOverride,
  deleteCutOverride,
  type CutOverride,
} from "@/lib/media/api"
import { useMediaEvents } from "@/lib/media/use-media-events"
import {
  formatFamily,
  isBlurFillEligible,
  pickDefaultPreset,
} from "@/lib/output-presets/format"
import type { OutputPreset } from "@/lib/output-presets/types"
import { useOutputPresets } from "@/lib/output-presets/hooks"
import {
  defaultSubtitleStyleCreateInput,
  useCreateSubtitleStyle,
  useSubtitleStyle,
  useUpdateSubtitleStyle,
} from "@/lib/subtitle-styles/hooks"
import { getSubtitleStyle } from "@/lib/subtitle-styles/api"
import {
  CAPTION_GOOGLE_FONTS_HREF,
  cueLayoutFromStyle,
  DEFAULT_SUBTITLE_STYLE,
  draftFromSubtitleStyle,
  type SubtitleStyleDraft,
} from "@/lib/subtitle-styles/types"
import { useMediaTimeline } from "@/lib/timeline/hooks"
import {
  cutRangeInTimeline,
  keepRangeInTimeline,
} from "@/lib/timeline/optimistic"
import type { Timeline } from "@/lib/timeline/types"
import { useMediaTranscript } from "@/lib/transcript/hooks"
import { cuesFromTranscriptAndTimeline } from "@/lib/watch/subtitle-cues"
import { Loader2 } from "lucide-react"
import { queryKeys } from "@/lib/query/keys"
import { useQueryClient } from "@tanstack/react-query"
import { useParams } from "next/navigation"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

/**
 * True when the main video is really moving forward: not paused, not seeking
 * and with enough data buffered. Mirrors (crop preview, blur fill) follow this
 * so they freeze while the main player is loading instead of running ahead.
 */
function isAdvancing(video: HTMLVideoElement) {
  return (
    !video.paused &&
    !video.seeking &&
    video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
  )
}

/** Steps a silence reanalyze re-runs before the timeline is rebuilt. */
const REBUILD_STEP_KINDS = ["silence", "text"]
const ACTIVE_STEP_STATUSES = ["queued", "running"]
/** Safety net: never lock the timeline longer than this. */
const REBUILD_TIMEOUT_MS = 3 * 60_000

function BlurFillLayer({
  src,
  mainVideo,
}: {
  src: string
  mainVideo: HTMLVideoElement | null
}) {
  const blurRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const blur = blurRef.current
    if (!blur || !mainVideo) return
    const sync = () => {
      try {
        if (Math.abs(blur.currentTime - mainVideo.currentTime) > 0.25) {
          blur.currentTime = mainVideo.currentTime
        }
      } catch {
        // ignore seek race
      }
      if (isAdvancing(mainVideo)) {
        if (blur.paused) void blur.play().catch(() => {})
      } else if (!blur.paused) {
        blur.pause()
      }
    }
    sync()
    mainVideo.addEventListener("timeupdate", sync)
    mainVideo.addEventListener("play", sync)
    mainVideo.addEventListener("pause", sync)
    mainVideo.addEventListener("seeked", sync)
    mainVideo.addEventListener("seeking", sync)
    mainVideo.addEventListener("waiting", sync)
    mainVideo.addEventListener("playing", sync)
    return () => {
      mainVideo.removeEventListener("timeupdate", sync)
      mainVideo.removeEventListener("play", sync)
      mainVideo.removeEventListener("pause", sync)
      mainVideo.removeEventListener("seeked", sync)
      mainVideo.removeEventListener("seeking", sync)
      mainVideo.removeEventListener("waiting", sync)
      mainVideo.removeEventListener("playing", sync)
    }
  }, [mainVideo, src])

  return (
    <video
      ref={blurRef}
      src={src}
      className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-90 blur-2xl"
      muted
      playsInline
      preload="metadata"
      aria-hidden
    />
  )
}

function useCaptionPreviewFonts(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const id = "studio-caption-fonts"
    if (document.getElementById(id)) return
    const link = document.createElement("link")
    link.id = id
    link.rel = "stylesheet"
    link.href = CAPTION_GOOGLE_FONTS_HREF
    document.head.appendChild(link)
  }, [enabled])
}

function previewObjectFit(preset: OutputPreset | null): "contain" | "cover" {
  if (!preset) return "cover"
  const family = formatFamily(preset)
  // Vertical / cropped formats fill the phone. Others letterbox with black bars.
  if (family === "portrait") return "cover"
  if (preset.cropMode !== "none" && preset.aspectRatio === "9:16")
    return "cover"
  return "contain"
}

function lookFromDraft(draft: SubtitleStyleDraft): SubtitleLook {
  return {
    fontFamily: draft.fontFamily,
    fontSize: draft.fontSize,
    baseColor: draft.baseColor,
    highlightColor: draft.highlightColor,
    outlineColor: draft.outlineColor,
    outlineSize: draft.outlineSize,
    uppercase: draft.uppercase,
    verticalPercent: draft.verticalPercent,
  }
}

export default function MediaWatchPage() {
  const params = useParams<{ id: string }>()
  const mediaId = params.id
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clipError, setClipError] = useState<string | null>(null)
  const [previewPresetId, setPreviewPresetId] = useState<string | null>(null)
  const [stylePreview, setStylePreview] = useState<SubtitleStyleDraft | null>(
    null
  )
  const [styleSaving, setStyleSaving] = useState(false)
  /** Set when a save triggers a reanalyze; cleared by the next save. */
  const [rebuild, setRebuild] = useState<{
    since: number
    timedOut: boolean
  } | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  /**
   * Keep overrides created this session — fallback for undo when the API
   * can't list overrides. Optimistic entries use a `temp-` id until saved.
   */
  const [sessionKeeps, setSessionKeeps] = useState<CutOverride[]>([])
  /** Temp keeps re-cut before their POST returned: delete once saved. */
  const cancelledKeepsRef = useRef(new Set<string>())
  const [lastTimelineEventAt, setLastTimelineEventAt] = useState(0)

  const { data: media } = useMedia(mediaId)
  const { data: stepsPayload } = useMediaSteps(mediaId)
  const steps = stepsPayload?.steps ?? media?.steps ?? []
  useMediaEvents(mediaId)

  const configQuery = useMediaConfiguration(mediaId)
  const updateConfig = useUpdateMediaConfiguration(mediaId)
  const updateClipMut = useUpdateClip(mediaId)
  const createStyle = useCreateSubtitleStyle()
  const updateStyle = useUpdateSubtitleStyle()
  const playback = useMediaPlayback(mediaId, !!mediaId)
  const { data: presets = [] } = useOutputPresets()

  const burnSubtitles = !!configQuery.data?.burnSubtitles
  useCaptionPreviewFonts(burnSubtitles)
  const linkedStyleId = configQuery.data?.subtitleStyleId ?? null
  const styleQuery = useSubtitleStyle(burnSubtitles ? linkedStyleId : null)
  const activeStyle = styleQuery.data ?? null

  const timelineQuery = useMediaTimeline(mediaId)
  const detectionsQuery = useMediaDetections(mediaId, {
    mediaStatus: media?.status,
    steps,
  })
  const transcriptQuery = useMediaTranscript(
    burnSubtitles ? mediaId : null,
    burnSubtitles
  )

  useTimelineEvents(
    mediaId,
    useCallback(() => setLastTimelineEventAt(Date.now()), [])
  )

  // Timeline is rebuilding from the save until: the reanalyzed steps are
  // idle, a timeline.updated arrived after the save, and the timeline was
  // refetched after that event (the refetch is deferred to the last rebuild
  // by lib/query/invalidate.ts).
  const rebuildStepsActive = steps.some(
    (s) =>
      REBUILD_STEP_KINDS.includes(s.kind) &&
      ACTIVE_STEP_STATUSES.includes(s.status)
  )
  const timelineRebuilding =
    !!rebuild &&
    !rebuild.timedOut &&
    (updateConfig.isPending ||
      lastTimelineEventAt < rebuild.since ||
      timelineQuery.dataUpdatedAt < lastTimelineEventAt ||
      rebuildStepsActive ||
      timelineQuery.isFetching)

  const draftLook = useMemo(() => {
    const base = draftFromSubtitleStyle(activeStyle)
    return stylePreview ? { ...base, ...stylePreview } : base
  }, [activeStyle, stylePreview])

  const subtitleLook = useMemo(() => lookFromDraft(draftLook), [draftLook])

  const subtitleCues = useMemo(() => {
    if (!burnSubtitles) return []
    const words = transcriptQuery.data?.words
    const segments = timelineQuery.data?.segments
    if (!words?.length || !segments?.length) return []
    return cuesFromTranscriptAndTimeline(
      words,
      segments,
      cueLayoutFromStyle(activeStyle, draftLook)
    )
  }, [
    burnSubtitles,
    transcriptQuery.data?.words,
    timelineQuery.data?.segments,
    activeStyle,
    draftLook,
  ])

  const playerRef = useRef<VideoPlayerRef>(null)
  const cropVideoRef = useRef<HTMLVideoElement | null>(null)
  const skipPreviewRevertRef = useRef(false)
  const [mainVideo, setMainVideo] = useState<HTMLVideoElement | null>(null)
  const [videoReady, setVideoReady] = useState(false)
  const [playing, setPlaying] = useState(false)

  const timeline = timelineQuery.data
  const segments = timeline?.segments ?? EMPTY_SEGMENTS
  const editorDecisions = useMemo(
    () =>
      buildEditorDecisions(
        detectionsQuery.data ?? [],
        timeline?.decisions ?? []
      ),
    [detectionsQuery.data, timeline?.decisions]
  )
  const overridesQuery = useMediaOverrides(mediaId)
  const queryClient = useQueryClient()

  // Ranges kept by the user: timeline decisions (always), plus keep
  // overrides from the API (with ids → undo survives reload) and this
  // session's overrides (undo even when the API can't list them).
  const knownOverrides = useMemo(() => {
    const byId = new Map<string, CutOverride>()
    for (const o of overridesQuery.data ?? []) byId.set(o.id, o)
    for (const o of sessionKeeps) byId.set(o.id, o)
    return byId
  }, [overridesQuery.data, sessionKeeps])

  const keptRanges = useMemo<KeptRange[]>(
    () => [
      ...editorDecisions
        .filter((d) => d.modifiedByUser && d.effectiveAction === "keep")
        .map((d) => ({
          sourceStartMs: d.sourceStartMs,
          sourceEndMs: d.sourceEndMs,
        })),
      ...[...knownOverrides.values()]
        .filter((o) => o.action === "keep")
        .map((o) => ({
          sourceStartMs: o.sourceStartMs,
          sourceEndMs: o.sourceEndMs,
          // Temp (unsaved) keeps can be re-cut too: the delete waits for
          // the save (see keepCut).
          overrideId: o.id,
        })),
    ],
    [editorDecisions, knownOverrides]
  )

  const detectionRanges = useMemo(
    () =>
      new Map(
        (detectionsQuery.data ?? []).map((d) => [
          d.id,
          { startMs: d.sourceStartMs, endMs: d.sourceEndMs },
        ])
      ),
    [detectionsQuery.data]
  )

  /**
   * Apply a timeline edit to the cache right away and return an undo that
   * restores the previous timeline — unless the server's one replaced it.
   */
  function applyOptimisticTimeline(
    edit: (current: Timeline) => Timeline
  ): () => void {
    const key = queryKeys.timeline.byMedia(mediaId)
    const previous = queryClient.getQueryData<Timeline>(key)
    if (!previous) return () => {}
    const optimistic = edit(previous)
    queryClient.setQueryData<Timeline>(key, optimistic)
    return () => {
      if (queryClient.getQueryData<Timeline>(key) === optimistic) {
        queryClient.setQueryData<Timeline>(key, previous)
      } else {
        void queryClient.invalidateQueries({ queryKey: key, exact: true })
      }
    }
  }

  function setOverridesCache(update: (list: CutOverride[]) => CutOverride[]) {
    queryClient.setQueryData<CutOverride[]>(
      queryKeys.media.overrides(mediaId),
      (prev) => (prev ? update(prev) : prev)
    )
    setSessionKeeps(update)
  }

  async function keepCut(cut: TimelineCut) {
    if (!mediaId) return
    setSaveError(null)
    const range = { startMs: cut.sourceStartMs, endMs: cut.sourceEndMs }
    const tempId = `temp-${cut.id}-${Date.now()}`
    const temp: CutOverride = {
      id: tempId,
      mediaFileId: mediaId,
      action: "keep",
      sourceStartMs: cut.sourceStartMs,
      sourceEndMs: cut.sourceEndMs,
      createdAt: new Date().toISOString(),
    }
    // Instant: the cut disappears and the range shows as kept.
    const revertTimeline = applyOptimisticTimeline((tl) =>
      keepRangeInTimeline(tl, range, detectionRanges)
    )
    setOverridesCache((list) => [...list, temp])
    let saved: CutOverride
    try {
      saved = await createCutOverride(mediaId, {
        action: "keep",
        sourceStartMs: cut.sourceStartMs,
        sourceEndMs: cut.sourceEndMs,
      })
    } catch (err) {
      if (cancelledKeepsRef.current.delete(tempId)) {
        // Already re-cut by the user: the failed keep needs no revert.
        void queryClient.invalidateQueries({
          queryKey: queryKeys.timeline.byMedia(mediaId),
          exact: true,
        })
        return
      }
      revertTimeline()
      setOverridesCache((list) => list.filter((o) => o.id !== tempId))
      setSaveError(
        err instanceof Error && err.message
          ? `Impossible de garder ce passage : ${err.message}`
          : "Impossible de garder ce passage."
      )
      return
    }

    if (cancelledKeepsRef.current.delete(tempId)) {
      // Re-cut while saving: the UI already shows the cut, just delete it.
      try {
        await deleteCutOverride(saved.id)
      } catch (err) {
        resyncKeeps()
        setSaveError(
          err instanceof Error && err.message
            ? `Impossible de recouper ce passage : ${err.message}`
            : "Impossible de recouper ce passage."
        )
      }
      return
    }
    setOverridesCache((list) => list.map((o) => (o.id === tempId ? saved : o)))
  }

  /** Drop local guesses and reload the real timeline + overrides. */
  function resyncKeeps() {
    setSessionKeeps([])
    void queryClient.invalidateQueries({
      queryKey: queryKeys.timeline.byMedia(mediaId),
      exact: true,
    })
    void queryClient.invalidateQueries({
      queryKey: queryKeys.media.overrides(mediaId),
      exact: true,
    })
  }

  async function undoKeep(overrideId: string) {
    const override = knownOverrides.get(overrideId)
    if (!override) return
    setSaveError(null)
    const range = {
      startMs: override.sourceStartMs,
      endMs: override.sourceEndMs,
    }
    // Instant: the range is cut again and loses its kept marker.
    const revertTimeline = applyOptimisticTimeline((tl) =>
      cutRangeInTimeline(tl, range, detectionRanges)
    )
    setOverridesCache((list) => list.filter((o) => o.id !== overrideId))
    if (overrideId.startsWith("temp-")) {
      // Its POST is still in flight: keepCut deletes it once saved.
      cancelledKeepsRef.current.add(overrideId)
      return
    }
    try {
      await deleteCutOverride(overrideId)
    } catch (err) {
      revertTimeline()
      setOverridesCache((list) =>
        list.some((o) => o.id === overrideId) ? list : [...list, override]
      )
      setSaveError(
        err instanceof Error && err.message
          ? `Impossible de recouper ce passage : ${err.message}`
          : "Impossible de recouper ce passage."
      )
    }
  }

  const sourceDurationMs = useMemo(() => {
    if (media?.durationMs && media.durationMs > 0) return media.durationMs
    let maxMs = 0
    for (const segment of segments) {
      if (segment.sourceEndMs > maxMs) maxMs = segment.sourceEndMs
    }
    for (const decision of editorDecisions) {
      if (decision.sourceEndMs > maxMs) maxMs = decision.sourceEndMs
    }
    return maxMs
  }, [media?.durationMs, segments, editorDecisions])
  const outputDurationMs =
    segments.length > 0
      ? segments[segments.length - 1].outputEndMs
      : (timeline?.durationMs ?? 0)
  const timelineVersion = timeline
    ? `${timeline.id ?? "watch"}:${timeline.version ?? 0}:${timeline.fingerprint}`
    : null

  const clipsEnabled =
    media?.status === "ready" ||
    media?.status === "rendering" ||
    steps.some((s) => s.kind === "llm" && s.status === "completed")
  const { data: mediaClips = [], isLoading: clipsLoading } = useMediaClips(
    mediaId,
    clipsEnabled
  )
  const clips = mediaClips

  useEffect(() => {
    const saved = configQuery.data?.outputPresetId ?? null
    if (saved) setPreviewPresetId(saved)
  }, [configQuery.data?.outputPresetId])

  const selectedPreset = useMemo(() => {
    const id = previewPresetId ?? configQuery.data?.outputPresetId ?? null
    if (id) {
      const found = presets.find((p) => p.id === id)
      if (found) return found
    }
    return (
      presets.find(
        (p) => p.aspectRatio === "9:16" && formatFamily(p) === "portrait"
      ) ??
      presets.find((p) => formatFamily(p) === "portrait") ??
      pickDefaultPreset(presets, media?.width, media?.height)
    )
  }, [
    previewPresetId,
    configQuery.data?.outputPresetId,
    presets,
    media?.width,
    media?.height,
  ])

  const objectFit = previewObjectFit(selectedPreset)
  const showBlurFill =
    !!configQuery.data?.blurFill && isBlurFillEligible(selectedPreset)

  const src = playback.data?.url ?? null
  const playbackPending = playback.isPending && !src
  const playbackError = playback.isError && !src

  const timelinePlayer = useTimelinePlayer(
    mainVideo,
    segments,
    src,
    timelineVersion
  )

  useEffect(() => {
    if (!src) {
      setMainVideo(null)
      setVideoReady(false)
      setPlaying(false)
      return
    }
    let cancelled = false
    const attach = () => {
      const el = playerRef.current?.videoElement ?? null
      if (!cancelled) setMainVideo(el)
      if (!el && !cancelled) requestAnimationFrame(attach)
    }
    attach()
    return () => {
      cancelled = true
    }
  }, [src])

  const editedClock = useMemo(
    () =>
      segments.length > 0 && outputDurationMs > 0
        ? {
            durationMs: outputDurationMs,
            subscribe: timelinePlayer.subscribe,
            onSeekMs: (outputMs: number) =>
              timelinePlayer.seekOutput(
                Math.max(0, Math.min(outputDurationMs, outputMs))
              ),
          }
        : undefined,
    [
      segments.length,
      outputDurationMs,
      timelinePlayer.subscribe,
      timelinePlayer.seekOutput,
    ]
  )

  useEffect(() => {
    if (!mainVideo) return
    const markReady = () => setVideoReady(true)
    if (mainVideo.readyState >= 1) {
      markReady()
      return
    }
    mainVideo.addEventListener("loadedmetadata", markReady)
    mainVideo.addEventListener("loadeddata", markReady)
    return () => {
      mainVideo.removeEventListener("loadedmetadata", markReady)
      mainVideo.removeEventListener("loadeddata", markReady)
    }
  }, [mainVideo])

  useEffect(() => {
    if (!mainVideo) {
      setPlaying(false)
      return
    }
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    setPlaying(!mainVideo.paused)
    mainVideo.addEventListener("play", onPlay)
    mainVideo.addEventListener("pause", onPause)
    return () => {
      mainVideo.removeEventListener("play", onPlay)
      mainVideo.removeEventListener("pause", onPause)
    }
  }, [mainVideo])

  useEffect(() => {
    const cropVideo = cropVideoRef.current
    if (!mainVideo || !cropVideo || !videoReady || !src) return

    if (cropVideo.getAttribute("src") !== src) {
      cropVideo.src = src
    }
    cropVideo.muted = true
    cropVideo.playsInline = true
    cropVideo.playbackRate = mainVideo.playbackRate

    const syncTime = (force = false) => {
      const drift = Math.abs(cropVideo.currentTime - mainVideo.currentTime)
      if (force || drift > 0.3) {
        try {
          cropVideo.currentTime = mainVideo.currentTime
        } catch {
          // ignore
        }
      }
    }

    const followPlay = () => {
      syncTime(true)
      if (isAdvancing(mainVideo)) {
        void cropVideo.play().catch(() => undefined)
      }
    }
    const followPause = () => cropVideo.pause()
    // Main is loading (buffering or mid-seek): freeze like it does.
    const followStall = () => cropVideo.pause()
    const followSeek = () => {
      syncTime(true)
      if (isAdvancing(mainVideo)) {
        void cropVideo.play().catch(() => undefined)
      }
    }
    const followRate = () => {
      cropVideo.playbackRate = mainVideo.playbackRate
    }
    const followTime = () => {
      if (!isAdvancing(mainVideo)) return
      syncTime(false)
      if (cropVideo.paused) void cropVideo.play().catch(() => undefined)
    }

    mainVideo.addEventListener("play", followPlay)
    mainVideo.addEventListener("playing", followPlay)
    mainVideo.addEventListener("pause", followPause)
    mainVideo.addEventListener("waiting", followStall)
    mainVideo.addEventListener("seeking", followStall)
    mainVideo.addEventListener("seeked", followSeek)
    mainVideo.addEventListener("ratechange", followRate)
    mainVideo.addEventListener("timeupdate", followTime)

    if (!mainVideo.paused) followPlay()

    return () => {
      mainVideo.removeEventListener("play", followPlay)
      mainVideo.removeEventListener("playing", followPlay)
      mainVideo.removeEventListener("pause", followPause)
      mainVideo.removeEventListener("waiting", followStall)
      mainVideo.removeEventListener("seeking", followStall)
      mainVideo.removeEventListener("seeked", followSeek)
      mainVideo.removeEventListener("ratechange", followRate)
      mainVideo.removeEventListener("timeupdate", followTime)
    }
  }, [mainVideo, videoReady, src])

  async function onToggleClip(clipId: string, selected: boolean) {
    if (!mediaId) return
    setClipError(null)
    try {
      await updateClipMut.mutateAsync({ clipId, selected })
    } catch (err) {
      setClipError(
        err instanceof Error ? err.message : "Failed to update clip selection"
      )
    }
  }

  function closeSettings() {
    setSettingsOpen(false)
    setStylePreview(null)
    if (skipPreviewRevertRef.current) {
      skipPreviewRevertRef.current = false
    } else {
      setPreviewPresetId(configQuery.data?.outputPresetId ?? null)
    }
  }

  return (
    <div className="relative min-h-svh overflow-x-hidden">
      <div
        className={
          settingsOpen
            ? "pointer-events-none relative min-h-svh w-full select-none"
            : "relative min-h-svh w-full"
        }
        inert={settingsOpen ? true : undefined}
        aria-hidden={settingsOpen || undefined}
      >
        <main className="flex w-full flex-col gap-4 py-6">
          <div className="mx-auto flex w-full max-w-6xl justify-end px-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSettingsOpen((open) => !open)}
            >
              Settings
            </Button>
          </div>

          {/*
            Column ratio 256fr:81fr keeps 16:9 stage and 9:16 phone at the same
            height without measuring (avoids the resize feedback loop).
          */}
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-start gap-4 px-6 lg:grid-cols-[minmax(0,256fr)_minmax(0,81fr)]">
            <div className="relative aspect-video min-w-0 overflow-hidden rounded-xl bg-black">
              {src && showBlurFill ? (
                <BlurFillLayer src={src} mainVideo={mainVideo} />
              ) : null}
              {src ? (
                <VideoPlayer
                  ref={playerRef}
                  src={src}
                  size="md"
                  className="absolute inset-0 size-full rounded-none"
                  editedClock={editedClock}
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-white/55">
                  {playbackError
                    ? "Video not ready yet"
                    : playbackPending
                      ? "Loading video…"
                      : "Waiting for video…"}
                </div>
              )}
              {burnSubtitles && subtitleCues.length > 0 ? (
                <SubtitleOverlay
                  video={mainVideo}
                  cues={subtitleCues}
                  look={subtitleLook}
                />
              ) : null}
            </div>

            <div
              className="relative mx-auto aspect-[9/16] w-full max-w-[11.25rem] overflow-hidden rounded-xl border border-black/10 bg-black lg:mx-0 lg:max-w-none"
              aria-hidden
            >
              {src ? (
                <video
                  ref={cropVideoRef}
                  className="absolute inset-0 size-full"
                  style={{
                    objectFit,
                    opacity: videoReady ? 1 : 0,
                    transition: "opacity 150ms ease-out",
                  }}
                  muted
                  playsInline
                  preload="metadata"
                />
              ) : null}
              {burnSubtitles && subtitleCues.length > 0 ? (
                <SubtitleOverlay
                  video={mainVideo}
                  cues={subtitleCues}
                  look={subtitleLook}
                  compact
                />
              ) : null}
            </div>
          </div>

          <div className="relative w-full px-2 sm:px-4">
            {saveError ? (
              <div
                role="alert"
                className="mb-2 rounded-lg border border-(--tl-border) bg-(--tl-surface) px-4 py-2 text-sm text-(--tl-orange-text)"
              >
                {saveError}
              </div>
            ) : null}
            {timelineRebuilding ? (
              <div
                role="status"
                aria-live="polite"
                className="absolute inset-x-2 inset-y-0 z-20 flex items-center justify-center rounded-xl bg-(--tl-bg)/70 backdrop-blur-[2px] sm:inset-x-4"
              >
                <div className="flex h-8 items-center gap-2.5 rounded-full border border-(--tl-surface-border) bg-(--tl-surface) px-4 text-sm text-(--tl-fg) shadow-sm">
                  <Loader2 className="size-4 animate-spin text-(--tl-orange)" />
                  Reconstruction de la timeline…
                </div>
              </div>
            ) : null}
            <div
              inert={timelineRebuilding || undefined}
              aria-busy={timelineRebuilding || undefined}
            >
              {sourceDurationMs > 0 && timeline && segments.length > 0 ? (
                <IntelligentTimeline
                  durationMs={sourceDurationMs}
                  outputDurationMs={outputDurationMs}
                  segments={segments}
                  decisions={editorDecisions}
                  playing={playing}
                  subscribe={timelinePlayer.subscribe}
                  onSeekSource={(ms) => timelinePlayer.seekAndPlay(ms)}
                  onPreviewDecision={(decision) =>
                    timelinePlayer.previewSourceRange(
                      decision.sourceStartMs,
                      decision.sourceEndMs
                    )
                  }
                  keptRanges={keptRanges}
                  onKeepCut={(cut) => void keepCut(cut)}
                  onUndoKeep={(id) => void undoKeep(id)}
                />
              ) : (
                <div className="rounded-xl border border-(--tl-border) bg-(--tl-bg) px-5 py-8 text-center text-sm text-(--tl-ruler)">
                  {timelineQuery.isPending
                    ? "Loading timeline…"
                    : "Timeline not ready — save silence settings to rebuild the edit."}
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      <MediaSettingsDrawer
        open={settingsOpen}
        onOpenChange={(open) => {
          if (open) setSettingsOpen(true)
          else closeSettings()
        }}
        onClose={closeSettings}
        config={configQuery.data}
        saving={updateConfig.isPending || styleSaving}
        presets={presets}
        subtitleStyle={activeStyle}
        clips={clips}
        clipsLoading={clipsLoading}
        clipsWaiting={!clipsEnabled}
        clipsError={clipError}
        clipsToggling={updateClipMut.isPending}
        onOutputPresetPreview={setPreviewPresetId}
        onSubtitleStylePreview={setStylePreview}
        clipVideoSrc={src}
        onClipPreviewStart={() => playerRef.current?.pause()}
        onToggleClip={(clipId, selected) => {
          void onToggleClip(clipId, selected)
        }}
        onSave={({ patch, subtitleStyle, reanalyze }) => {
          if (patch.outputPresetId) {
            setPreviewPresetId(patch.outputPresetId)
          }
          // Close right away; the save (and timeline rebuild) runs in the
          // background with a loader on the timeline.
          skipPreviewRevertRef.current = true
          setSettingsOpen(false)
          setSaveError(null)
          setStyleSaving(true)
          if (reanalyze) {
            const since = Date.now()
            setRebuild({ since, timedOut: false })
            window.setTimeout(() => {
              setRebuild((current) =>
                current?.since === since
                  ? { ...current, timedOut: true }
                  : current
              )
            }, REBUILD_TIMEOUT_MS)
          }
          void (async () => {
            try {
              let styleId = linkedStyleId

              if (subtitleStyle) {
                const existing = styleId
                  ? await getSubtitleStyle(styleId).catch(() => null)
                  : null
                const settings = {
                  ...(existing?.settings ?? DEFAULT_SUBTITLE_STYLE.settings),
                  verticalPercent: subtitleStyle.verticalPercent,
                }
                const stylePatch = {
                  fontFamily: subtitleStyle.fontFamily,
                  fontSize: subtitleStyle.fontSize,
                  baseColor: subtitleStyle.baseColor,
                  highlightColor: subtitleStyle.highlightColor,
                  outlineColor: subtitleStyle.outlineColor,
                  outlineSize: subtitleStyle.outlineSize,
                  wordsPerLine: subtitleStyle.wordsPerLine,
                  uppercase: subtitleStyle.uppercase,
                  settings,
                }
                if (styleId && existing) {
                  await updateStyle.mutateAsync({
                    id: styleId,
                    patch: stylePatch,
                  })
                } else {
                  const created = await createStyle.mutateAsync({
                    ...defaultSubtitleStyleCreateInput(),
                    ...stylePatch,
                  })
                  styleId = created.id
                }
              } else if (patch.burnSubtitles && !styleId) {
                const created = await createStyle.mutateAsync(
                  defaultSubtitleStyleCreateInput()
                )
                styleId = created.id
              }

              await updateConfig.mutateAsync({
                patch: {
                  ...patch,
                  ...(styleId ? { subtitleStyleId: styleId } : {}),
                },
                reanalyze,
              })
              setStylePreview(null)
            } catch (err) {
              skipPreviewRevertRef.current = false
              setRebuild(null)
              setStylePreview(null)
              setPreviewPresetId(configQuery.data?.outputPresetId ?? null)
              setSaveError(
                err instanceof Error && err.message
                  ? `Échec de l'enregistrement : ${err.message}`
                  : "Échec de l'enregistrement des réglages."
              )
            } finally {
              setStyleSaving(false)
            }
          })()
        }}
      />
    </div>
  )
}
