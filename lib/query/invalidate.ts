"use client"

import type { MediaStepsPayload } from "@/lib/media/types"
import { queryKeys } from "@/lib/query/keys"
import type { QueryClient, QueryKey } from "@tanstack/react-query"

/**
 * Batched, exact invalidation for realtime-driven refetches.
 *
 * Why: one save → reanalyze emits a burst of realtime events (media.updated,
 * step started/completed for silence + text, detections.updated and
 * timeline.updated per step). Invalidating per event — and by key *prefix*,
 * since `["media", id]` prefixes steps/detections/playback/configuration —
 * refetched every endpoint ~5×, including the 1.4 MB detections payload.
 *
 * - Always `exact: true`: invalidating the media detail never cascades.
 * - Light keys (steps, detail…) are coalesced over a short window.
 * - Heavy keys (timeline, detections) wait until the rebuild steps are idle.
 *   Every silence/text completion is followed by a timeline rebuild and a
 *   `timeline.updated` (studio-api records DetectionsUpdated unconditionally),
 *   so a pending timeline refetch also waits for that event — otherwise it
 *   would fetch the timeline built before the last step landed.
 */

const LIGHT_WINDOW_MS = 300
/** Folds the trailing events of a rebuild into one refetch. */
const HEAVY_SETTLE_MS = 1_500
/** Settle only right after a rebuild; manual edits refetch immediately. */
const REBUILD_RECENT_MS = 15_000
/** Never wait longer than this for the post-step timeline.updated. */
const TIMELINE_AWAIT_FALLBACK_MS = 10_000

/** Steps whose results feed detections + timeline during a reanalyze. */
export const REBUILD_STEPS = new Set(["silence", "text"])
const ACTIVE_STATUSES = new Set(["queued", "running"])

type Batch = {
  light: Map<string, QueryKey>
  heavy: Map<string, QueryKey>
  lightTimer: ReturnType<typeof setTimeout> | null
  heavyTimer: ReturnType<typeof setTimeout> | null
  /** A rebuild step finished; its timeline.updated hasn't arrived yet. */
  awaitingTimeline: boolean
  awaitTimer: ReturnType<typeof setTimeout> | null
  lastRebuildStepAt: number
}

const batchesByClient = new WeakMap<QueryClient, Map<string, Batch>>()

function batchFor(queryClient: QueryClient, mediaId: string): Batch {
  let byMedia = batchesByClient.get(queryClient)
  if (!byMedia) {
    byMedia = new Map()
    batchesByClient.set(queryClient, byMedia)
  }
  let batch = byMedia.get(mediaId)
  if (!batch) {
    batch = {
      light: new Map(),
      heavy: new Map(),
      lightTimer: null,
      heavyTimer: null,
      awaitingTimeline: false,
      awaitTimer: null,
      lastRebuildStepAt: 0,
    }
    byMedia.set(mediaId, batch)
  }
  return batch
}

export function rebuildStepsActive(queryClient: QueryClient, mediaId: string) {
  const payload = queryClient.getQueryData<MediaStepsPayload>(
    queryKeys.media.steps(mediaId)
  )
  return (
    payload?.steps?.some(
      (s) => REBUILD_STEPS.has(s.kind) && ACTIVE_STATUSES.has(s.status)
    ) ?? false
  )
}

function invalidateExact(queryClient: QueryClient, keys: QueryKey[]) {
  return Promise.all(
    keys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey, exact: true })
    )
  )
}

function flushHeavy(queryClient: QueryClient, mediaId: string) {
  const batch = batchFor(queryClient, mediaId)
  if (rebuildStepsActive(queryClient, mediaId)) return
  const timelineKey = JSON.stringify(queryKeys.timeline.byMedia(mediaId))
  const keys: QueryKey[] = []
  for (const [hash, key] of batch.heavy) {
    // Hold the timeline until the rebuild of the last step is published.
    if (hash === timelineKey && batch.awaitingTimeline) continue
    keys.push(key)
    batch.heavy.delete(hash)
  }
  if (keys.length) void invalidateExact(queryClient, keys)
}

function scheduleHeavy(queryClient: QueryClient, mediaId: string) {
  const batch = batchFor(queryClient, mediaId)
  if (batch.heavy.size === 0) return
  // Retried after the next light flush (step completion refreshes steps).
  if (rebuildStepsActive(queryClient, mediaId)) return
  if (batch.heavyTimer) clearTimeout(batch.heavyTimer)
  const recent = Date.now() - batch.lastRebuildStepAt < REBUILD_RECENT_MS
  batch.heavyTimer = setTimeout(
    () => {
      batch.heavyTimer = null
      flushHeavy(queryClient, mediaId)
    },
    recent ? HEAVY_SETTLE_MS : 0
  )
}

function scheduleLight(queryClient: QueryClient, mediaId: string) {
  const batch = batchFor(queryClient, mediaId)
  if (batch.lightTimer) return
  batch.lightTimer = setTimeout(async () => {
    batch.lightTimer = null
    const keys = [...batch.light.values()]
    batch.light.clear()
    await invalidateExact(queryClient, keys)
    // Steps may have just turned idle: release deferred heavy refetches.
    scheduleHeavy(queryClient, mediaId)
  }, LIGHT_WINDOW_MS)
}

/**
 * Queue exact invalidations for one media. `heavy` keys are deferred until
 * the silence/text steps are idle and coalesced into a single refetch.
 * Pass `timelineEvent` when reacting to `timeline.updated`.
 */
export function queueInvalidation(
  queryClient: QueryClient,
  mediaId: string,
  keys: QueryKey[],
  opts: { heavy?: boolean; timelineEvent?: boolean } = {}
) {
  const batch = batchFor(queryClient, mediaId)
  if (opts.timelineEvent) {
    batch.awaitingTimeline = false
    if (batch.awaitTimer) clearTimeout(batch.awaitTimer)
    batch.awaitTimer = null
  }
  const target = opts.heavy ? batch.heavy : batch.light
  for (const key of keys) target.set(JSON.stringify(key), key)
  if (opts.heavy) scheduleHeavy(queryClient, mediaId)
  else scheduleLight(queryClient, mediaId)
}

/**
 * A silence/text step finished: studio-api will rebuild the timeline and
 * publish `timeline.updated`. Hold any pending timeline refetch until then.
 */
export function noteRebuildStepCompleted(
  queryClient: QueryClient,
  mediaId: string
) {
  const batch = batchFor(queryClient, mediaId)
  batch.lastRebuildStepAt = Date.now()
  batch.awaitingTimeline = true
  if (batch.awaitTimer) clearTimeout(batch.awaitTimer)
  batch.awaitTimer = setTimeout(() => {
    batch.awaitTimer = null
    batch.awaitingTimeline = false
    scheduleHeavy(queryClient, mediaId)
  }, TIMELINE_AWAIT_FALLBACK_MS)
}
