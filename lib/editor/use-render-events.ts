"use client"

import { queryKeys } from "@/lib/query/keys"
import type { RenderBatch, RenderJob } from "@/lib/output-presets/types"
import { subscribeRealtime } from "@/lib/realtime/subscribe"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

/** Subscribe to media render realtime events. */
export function useRenderEvents(mediaId: string | null) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!mediaId) return

    return subscribeRealtime(mediaId, (data) => {
      const event = parseRenderEvent(data)
      if (!event) return
      if (event.mediaFileId && event.mediaFileId !== mediaId) return

      const key = queryKeys.renders.byMedia(mediaId)

      if (event.type === "render.progress" && event.renderId) {
        queryClient.setQueryData<RenderBatch[]>(key, (prev) => {
          if (!prev?.length) return prev
          return prev.map((batch) => {
            const inBatch =
              (event.batchId && batch.id === event.batchId) ||
              batch.outputs.some((o) => o.id === event.renderId)
            if (!inBatch) return batch

            const outputs = batch.outputs.map((o) => {
              if (o.id !== event.renderId) return o
              // encodePercent = this job only; percent = batch mean (do not mix).
              const encodePct = event.encodePercent ?? 0
              return {
                ...o,
                status:
                  o.status === "queued" || o.status === "pending"
                    ? "running"
                    : o.status,
                progress: Math.max(o.progress ?? 0, encodePct),
              }
            })
            // Prefer server batch mean; fall back to local mean. Never decrease.
            const localMean = batchMeanProgress(outputs)
            const next = Math.max(
              batch.progress ?? 0,
              event.percent ?? 0,
              localMean
            )
            return {
              ...batch,
              status:
                batch.status === "queued" || batch.status === "pending"
                  ? "running"
                  : batch.status,
              progress: next,
              outputs,
            }
          })
        })
        return
      }

      void queryClient.invalidateQueries({ queryKey: key })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.media.steps(mediaId),
      })
      void queryClient.invalidateQueries({
        queryKey: queryKeys.media.detail(mediaId),
        exact: true,
      })
    })
  }, [mediaId, queryClient])
}

/** Mean 0–100 across encodes; completed always counts as 100. */
export function batchMeanProgress(outputs: RenderJob[]): number {
  if (!outputs.length) return 0
  let sum = 0
  for (const o of outputs) {
    if (o.status === "completed") {
      sum += 100
      continue
    }
    if (
      o.status === "failed" ||
      o.status === "cancelled" ||
      o.status === "skipped"
    ) {
      continue
    }
    const p = o.progress ?? 0
    sum += p <= 1 && p > 0 ? p * 100 : Math.min(100, Math.max(0, p))
  }
  return sum / outputs.length
}

function parseRenderEvent(data: unknown): {
  type: string
  mediaFileId: string
  renderId: string
  batchId?: string
  percent?: number
  encodePercent?: number
} | null {
  if (!data || typeof data !== "object") return null
  const event = data as Record<string, unknown>
  const type =
    typeof event.type === "string" ? event.type.replace(/\.v\d+$/, "") : ""
  if (
    type !== "render.progress" &&
    type !== "render.completed" &&
    type !== "render.failed"
  ) {
    return null
  }

  const percent = readNumber(event, "percent")
  const encodePercent = readNumber(event, "encodePercent", "encode_percent")

  return {
    type,
    mediaFileId: readString(event, "mediaFileId", "media_file_id", "mediaId"),
    renderId: readString(event, "renderId", "render_id"),
    batchId: readString(event, "batchId", "batch_id") || undefined,
    // percent is batch-global; encodePercent is the single job (fallback: percent for old payloads).
    percent,
    encodePercent: encodePercent ?? percent,
  }
}

function readString(event: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = event[key]
    if (typeof value === "string" && value) return value
  }
  return ""
}

function readNumber(
  event: Record<string, unknown>,
  ...keys: string[]
): number | undefined {
  for (const key of keys) {
    const value = event[key]
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string" && value) {
      const n = Number(value)
      if (Number.isFinite(n)) return n
    }
  }
  return undefined
}
