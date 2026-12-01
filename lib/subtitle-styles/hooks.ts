"use client"

import { queryKeys } from "@/lib/query/keys"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  createSubtitleStyle,
  getSubtitleStyle,
  listSubtitleStyles,
  updateSubtitleStyle,
} from "./api"
import type { SubtitleStyle, SubtitleStylePatch } from "./types"
import { DEFAULT_SUBTITLE_STYLE } from "./types"

export function useSubtitleStyles() {
  return useQuery({
    queryKey: queryKeys.subtitleStyles.list(),
    queryFn: listSubtitleStyles,
    staleTime: 60_000,
  })
}

export function useSubtitleStyle(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.subtitleStyles.detail(id ?? ""),
    queryFn: () => getSubtitleStyle(id as string),
    enabled: !!id,
  })
}

/** Payload for a new per-media karaoke style (never reuse a shared row). */
export function defaultSubtitleStyleCreateInput(
  name = DEFAULT_SUBTITLE_STYLE.name
): SubtitleStylePatch & { name: string } {
  return {
    name,
    fontFamily: DEFAULT_SUBTITLE_STYLE.fontFamily ?? undefined,
    fontSize: DEFAULT_SUBTITLE_STYLE.fontSize ?? undefined,
    baseColor: DEFAULT_SUBTITLE_STYLE.baseColor ?? undefined,
    highlightColor: DEFAULT_SUBTITLE_STYLE.highlightColor ?? undefined,
    outlineColor: DEFAULT_SUBTITLE_STYLE.outlineColor ?? undefined,
    outlineSize: DEFAULT_SUBTITLE_STYLE.outlineSize ?? undefined,
    wordsPerLine: DEFAULT_SUBTITLE_STYLE.wordsPerLine ?? undefined,
    position: DEFAULT_SUBTITLE_STYLE.position ?? undefined,
    uppercase: DEFAULT_SUBTITLE_STYLE.uppercase,
    settings: { ...DEFAULT_SUBTITLE_STYLE.settings },
  }
}

export function useCreateSubtitleStyle() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: SubtitleStylePatch & { name: string }) =>
      createSubtitleStyle(input),
    onSuccess: (style) => {
      queryClient.setQueryData(
        queryKeys.subtitleStyles.detail(style.id),
        style
      )
      void queryClient.invalidateQueries({
        queryKey: queryKeys.subtitleStyles.list(),
      })
    },
  })
}

export function useUpdateSubtitleStyle() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; patch: SubtitleStylePatch }) =>
      updateSubtitleStyle(input.id, input.patch),
    onSuccess: (style) => {
      queryClient.setQueryData(
        queryKeys.subtitleStyles.detail(style.id),
        style
      )
      void queryClient.invalidateQueries({
        queryKey: queryKeys.subtitleStyles.list(),
      })
    },
  })
}
