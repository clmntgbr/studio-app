"use client"

import {
  VideoPlayer,
  type VideoPlayerRef,
} from "@/components/base/video-player/video-player"
import { MediaSettingsDrawer } from "@/components/media/media-settings-drawer"
import { Button } from "@/components/ui/button"
import {
  useMedia,
  useMediaConfiguration,
  useMediaPlayback,
  useMediaSteps,
  useMediaClips,
  useUpdateClip,
  useUpdateMediaConfiguration,
} from "@/lib/media/hooks"
import { useMediaEvents } from "@/lib/media/use-media-events"
import {
  formatFamily,
  pickDefaultPreset,
} from "@/lib/output-presets/format"
import type { OutputPreset } from "@/lib/output-presets/types"
import { useOutputPresets } from "@/lib/output-presets/hooks"
import { useParams } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"

function previewObjectFit(
  preset: OutputPreset | null
): "contain" | "cover" {
  if (!preset) return "cover"
  const family = formatFamily(preset)
  // Vertical / cropped formats fill the phone. Others letterbox with black bars.
  if (family === "portrait") return "cover"
  if (preset.cropMode !== "none" && preset.aspectRatio === "9:16") return "cover"
  return "contain"
}

export default function MediaWatchPage() {
  const params = useParams<{ id: string }>()
  const mediaId = params.id
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clipError, setClipError] = useState<string | null>(null)
  const [previewPresetId, setPreviewPresetId] = useState<string | null>(null)

  const { data: media } = useMedia(mediaId)
  const { data: stepsPayload } = useMediaSteps(mediaId)
  const steps = stepsPayload?.steps ?? media?.steps ?? []
  useMediaEvents(mediaId)

  const configQuery = useMediaConfiguration(mediaId)
  const updateConfig = useUpdateMediaConfiguration(mediaId)
  const updateClipMut = useUpdateClip(mediaId)
  const playback = useMediaPlayback(mediaId, !!mediaId)
  const { data: presets = [] } = useOutputPresets()

  const playerRef = useRef<VideoPlayerRef>(null)
  const cropVideoRef = useRef<HTMLVideoElement | null>(null)
  const skipPreviewRevertRef = useRef(false)
  const [mainVideo, setMainVideo] = useState<HTMLVideoElement | null>(null)
  const [videoReady, setVideoReady] = useState(false)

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

  const src = playback.data?.url ?? null
  const playbackPending = playback.isPending && !src
  const playbackError = playback.isError && !src

  useEffect(() => {
    if (!src) {
      setMainVideo(null)
      setVideoReady(false)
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
      void cropVideo.play().catch(() => undefined)
    }
    const followPause = () => cropVideo.pause()
    const followSeek = () => syncTime(true)
    const followRate = () => {
      cropVideo.playbackRate = mainVideo.playbackRate
    }
    const followTime = () => {
      if (!mainVideo.paused) syncTime(false)
    }

    mainVideo.addEventListener("play", followPlay)
    mainVideo.addEventListener("playing", followPlay)
    mainVideo.addEventListener("pause", followPause)
    mainVideo.addEventListener("seeked", followSeek)
    mainVideo.addEventListener("ratechange", followRate)
    mainVideo.addEventListener("timeupdate", followTime)

    if (!mainVideo.paused) followPlay()

    return () => {
      mainVideo.removeEventListener("play", followPlay)
      mainVideo.removeEventListener("playing", followPlay)
      mainVideo.removeEventListener("pause", followPause)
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

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => setSettingsOpen(true)}
        >
          Settings
        </Button>
      </div>

      {/*
        Column ratio 256fr:81fr keeps 16:9 stage and 9:16 phone at the same
        height without measuring (avoids the resize feedback loop).
      */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,256fr)_minmax(0,81fr)]">
        <div className="relative aspect-video min-w-0 overflow-hidden rounded-xl bg-black">
          {src ? (
            <VideoPlayer
              ref={playerRef}
              src={src}
              size="md"
              className="absolute inset-0 size-full rounded-none"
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
        </div>
      </div>

      <MediaSettingsDrawer
        open={settingsOpen}
        onOpenChange={(open) => {
          setSettingsOpen(open)
          if (!open) {
            if (skipPreviewRevertRef.current) {
              skipPreviewRevertRef.current = false
            } else {
              setPreviewPresetId(configQuery.data?.outputPresetId ?? null)
            }
          }
        }}
        config={configQuery.data}
        saving={updateConfig.isPending}
        presets={presets}
        clips={clips}
        clipsLoading={clipsLoading}
        clipsWaiting={!clipsEnabled}
        clipsError={clipError}
        clipsToggling={updateClipMut.isPending}
        onOutputPresetPreview={setPreviewPresetId}
        onToggleClip={(clipId, selected) => {
          void onToggleClip(clipId, selected)
        }}
        onSave={({ patch, reanalyze }) => {
          if (patch.outputPresetId) {
            setPreviewPresetId(patch.outputPresetId)
          }
          skipPreviewRevertRef.current = true
          void updateConfig
            .mutateAsync({ patch, reanalyze })
            .then(() => setSettingsOpen(false))
            .catch(() => {
              skipPreviewRevertRef.current = false
            })
        }}
      />
    </main>
  )
}
