"use client"

import { queryKeys } from "@/lib/query/keys"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { getMediaTimeline, previewMediaTimeline } from "./api"

export function useMediaTimeline(mediaId: string | null) {
  return useQuery({
    queryKey: queryKeys.timeline.byMedia(mediaId ?? ""),
    queryFn: () => getMediaTimeline(mediaId as string),
    enabled: !!mediaId,
    // Keep last good timeline visible while a silence reanalyze rebuilds.
    placeholderData: (previous) => previous,
    retry: (count, err) => {
      const msg = err instanceof Error ? err.message.toLowerCase() : ""
      if (msg.includes("not found")) return false
      return count < 2
    },
  })
}

export function usePreviewTimeline(mediaId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => previewMediaTimeline(mediaId),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.timeline.byMedia(mediaId), data)
    },
  })
}
