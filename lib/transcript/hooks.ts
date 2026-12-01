"use client"

import { queryKeys } from "@/lib/query/keys"
import { useQuery } from "@tanstack/react-query"
import { getMediaTranscript } from "./api"

export function useMediaTranscript(mediaId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.transcript.byMedia(mediaId ?? ""),
    queryFn: () => getMediaTranscript(mediaId as string),
    enabled: !!mediaId && enabled,
    retry: false,
  })
}
