"use client"

import { queryKeys } from "@/lib/query/keys"
import type { Media, MediaStepsPayload } from "@/lib/media/types"
import {
  noteRebuildStepCompleted,
  queueInvalidation,
  REBUILD_STEPS,
  rebuildStepsActive,
} from "@/lib/query/invalidate"
import { subscribeRealtime } from "@/lib/realtime/subscribe"
import { useQueryClient, type QueryKey } from "@tanstack/react-query"
import { useEffect } from "react"

const MEDIA_EVENT_TYPES = new Set([
  "media.step_started",
  "media.step_progress",
  "media.step_completed",
  "media.step_failed",
  "media.updated",
  "detections.updated",
])

/** Subscribe to media/pipeline realtime events; invalidate instead of polling. */
export function useMediaEvents(mediaId: string | null) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!mediaId) return

    return subscribeRealtime(mediaId, (data) => {
      const event = parseMediaEvent(data)
      if (!event) return
      if (event.mediaId && event.mediaId !== mediaId) return

      if (event.type === "media.step_progress") {
        patchStepProgress(queryClient, mediaId, event.step, event.percent)
        return
      }

      if (event.type === "detections.updated") {
        // Detections never change status/steps (step events cover those).
        // Overrides (kind "override") don't touch detections either — only
        // the timeline, which timeline.updated refetches.
        if (event.kind !== "override") {
          queueInvalidation(
            queryClient,
            mediaId,
            [queryKeys.media.detections(mediaId)],
            { heavy: true }
          )
        }
        return
      }

      const completedStep =
        event.type === "media.step_completed" ? event.step : ""
      const isStepEvent =
        event.type === "media.step_started" ||
        event.type === "media.step_completed" ||
        event.type === "media.step_failed"

      // Light: cheap status payloads, coalesced (see queueInvalidation).
      const light: QueryKey[] = []

      if (isStepEvent && REBUILD_STEPS.has(event.step)) {
        // Reanalyze steps: apply the status from the event instead of
        // refetching per event; reconcile steps + detail once when idle.
        patchStepStatus(
          queryClient,
          mediaId,
          event.step,
          STEP_STATUS[event.type]
        )
        if (completedStep) noteRebuildStepCompleted(queryClient, mediaId)
        if (!rebuildStepsActive(queryClient, mediaId)) {
          light.push(
            queryKeys.media.detail(mediaId),
            queryKeys.media.steps(mediaId)
          )
        }
      } else {
        light.push(
          queryKeys.media.list(),
          queryKeys.media.detail(mediaId),
          queryKeys.media.steps(mediaId)
        )
      }

      // Playback only changes when a proxy appears — not on every status flip.
      const playback = queryClient.getQueryData<{ kind?: string }>(
        queryKeys.media.playback(mediaId)
      )
      if (
        completedStep === "proxy" ||
        completedStep === "probe" ||
        (event.type === "media.updated" && playback?.kind !== "proxy")
      ) {
        light.push(queryKeys.media.playback(mediaId))
      }

      if (completedStep === "llm" || completedStep === "transcribe") {
        light.push(queryKeys.media.llmArtifacts(mediaId))
        light.push(queryKeys.clips.byMedia(mediaId))
      }

      if (light.length) queueInvalidation(queryClient, mediaId, light)

      // Heavy: detections (~MB) refetch once the rebuild has settled.
      if (completedStep === "llm") {
        queueInvalidation(
          queryClient,
          mediaId,
          [queryKeys.media.detections(mediaId)],
          { heavy: true }
        )
      }
    })
  }, [mediaId, queryClient])
}

const STEP_STATUS: Record<string, string> = {
  "media.step_started": "running",
  "media.step_completed": "completed",
  "media.step_failed": "failed",
}

/** Apply a step status from a realtime event to the cached steps + detail. */
function patchStepStatus(
  queryClient: ReturnType<typeof useQueryClient>,
  mediaId: string,
  step: string,
  status: string | undefined
) {
  if (!step || !status) return
  const apply = <T extends { kind: string; status: string; progress: number }>(
    steps: T[]
  ) =>
    steps.map((s) =>
      s.kind === step
        ? {
            ...s,
            status,
            progress: status === "completed" ? 1 : s.progress,
          }
        : s
    )

  queryClient.setQueryData<MediaStepsPayload>(
    queryKeys.media.steps(mediaId),
    (prev) =>
      prev?.steps?.length ? { ...prev, steps: apply(prev.steps) } : prev
  )
  queryClient.setQueryData<Media>(queryKeys.media.detail(mediaId), (prev) =>
    prev?.steps?.length ? { ...prev, steps: apply(prev.steps) } : prev
  )
}

function patchStepProgress(
  queryClient: ReturnType<typeof useQueryClient>,
  mediaId: string,
  step: string,
  percent: number | undefined
) {
  if (!step) return
  const progress =
    percent == null || !Number.isFinite(percent)
      ? undefined
      : percent > 1
        ? percent / 100
        : percent

  queryClient.setQueryData<MediaStepsPayload>(
    queryKeys.media.steps(mediaId),
    (prev) => {
      if (!prev?.steps?.length) return prev
      return {
        ...prev,
        steps: prev.steps.map((s) =>
          s.kind === step
            ? {
                ...s,
                status:
                  s.status === "queued" || s.status === "pending"
                    ? "running"
                    : s.status,
                progress:
                  progress == null
                    ? s.progress
                    : Math.max(s.progress ?? 0, progress),
              }
            : s
        ),
      }
    }
  )

  queryClient.setQueryData<Media>(queryKeys.media.detail(mediaId), (prev) => {
    if (!prev?.steps?.length) return prev
    return {
      ...prev,
      steps: prev.steps.map((s) =>
        s.kind === step
          ? {
              ...s,
              status:
                s.status === "queued" || s.status === "pending"
                  ? "running"
                  : s.status,
              progress:
                progress == null
                  ? s.progress
                  : Math.max(s.progress ?? 0, progress),
            }
          : s
      ),
    }
  })
}

function parseMediaEvent(data: unknown): {
  type: string
  mediaId: string
  step: string
  kind: string
  percent?: number
} | null {
  if (!data || typeof data !== "object") return null
  const event = data as Record<string, unknown>
  const type =
    typeof event.type === "string" ? event.type.replace(/\.v\d+$/, "") : ""
  if (!MEDIA_EVENT_TYPES.has(type)) return null

  const percentRaw = event.percent
  const percent =
    typeof percentRaw === "number"
      ? percentRaw
      : typeof percentRaw === "string"
        ? Number(percentRaw)
        : undefined

  return {
    type,
    mediaId: readString(event, "mediaId", "media_id"),
    step: readString(event, "step"),
    kind: readString(event, "kind"),
    percent: Number.isFinite(percent) ? percent : undefined,
  }
}

function readString(event: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = event[key]
    if (typeof value === "string" && value) return value
  }
  return ""
}
