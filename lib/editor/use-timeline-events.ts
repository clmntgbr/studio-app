"use client"

import { queryKeys } from "@/lib/query/keys"
import { queueInvalidation } from "@/lib/query/invalidate"
import { subscribeRealtime } from "@/lib/realtime/subscribe"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

export function useTimelineEvents(
  mediaId: string | null,
  onUpdated: () => void
) {
  const queryClient = useQueryClient()
  const onUpdatedRef = useRef(onUpdated)

  useEffect(() => {
    onUpdatedRef.current = onUpdated
  }, [onUpdated])

  useEffect(() => {
    if (!mediaId) return

    return subscribeRealtime(mediaId, (data) => {
      const event = parseTimelineUpdated(data)
      if (!event) return
      if (event.mediaId && event.mediaId !== mediaId) return

      onUpdatedRef.current()
      // Detections arrive via detections.updated (useMediaEvents); the
      // rebuild never changes configuration. Timeline alone, deferred so a
      // multi-step rebuild refetches it once.
      queueInvalidation(
        queryClient,
        mediaId,
        [queryKeys.timeline.byMedia(mediaId)],
        { heavy: true, timelineEvent: true }
      )
    })
  }, [mediaId, queryClient])
}

function parseTimelineUpdated(data: unknown): { mediaId: string } | null {
  if (!data || typeof data !== "object") return null
  const event = data as Record<string, unknown>
  const type =
    typeof event.type === "string" ? event.type.replace(/\.v\d+$/, "") : ""
  if (type !== "timeline.updated") return null

  return {
    mediaId: readString(event, "mediaId", "media_id"),
  }
}

function readString(event: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = event[key]
    if (typeof value === "string" && value) return value
  }
  return ""
}
