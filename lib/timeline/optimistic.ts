import type {
  Timeline,
  TimelineDecision,
  TimelineSegment,
} from "@/lib/timeline/types"

/**
 * Local, instant edits of a timeline while the API rebuilds the real one
 * (keep / re-cut a source range). The server timeline replaces the result as
 * soon as it is refetched; callers restore the previous value on failure.
 */

type Range = { startMs: number; endMs: number }

/** Re-number segments and recompute their output (edited) times. */
function withOutputTimes(segments: TimelineSegment[]): TimelineSegment[] {
  let out = 0
  return segments
    .filter((s) => s.sourceEndMs > s.sourceStartMs)
    .sort((a, b) => a.sourceStartMs - b.sourceStartMs)
    .map((s, index) => {
      const length = s.sourceEndMs - s.sourceStartMs
      const next = {
        ...s,
        segmentIndex: index,
        outputStartMs: out,
        outputEndMs: out + length,
      }
      out += length
      return next
    })
}

function overlapsHalf(range: Range, start: number, end: number) {
  const length = end - start
  if (length <= 0) return false
  const overlap = Math.min(end, range.endMs) - Math.max(start, range.startMs)
  return overlap * 2 >= length
}

/** Mirrors studio-api's override matching (≥ 50% of the detection). */
function retagDecisions(
  decisions: TimelineDecision[],
  detectionRanges: ReadonlyMap<string, Range>,
  range: Range,
  action: "keep" | "remove",
  origin: string
): TimelineDecision[] {
  return decisions.map((d) => {
    const det = detectionRanges.get(d.detectionId)
    if (!det || !overlapsHalf(range, det.startMs, det.endMs)) return d
    return { ...d, action, origin }
  })
}

function finalize(
  timeline: Timeline,
  segments: TimelineSegment[],
  decisions: TimelineDecision[]
): Timeline {
  const next = withOutputTimes(segments)
  return {
    ...timeline,
    segments: next,
    decisions,
    durationMs: next.length ? next[next.length - 1].outputEndMs : 0,
  }
}

/** Keep [startMs, endMs]: fold the range into the surrounding segments. */
export function keepRangeInTimeline(
  timeline: Timeline,
  range: Range,
  detectionRanges: ReadonlyMap<string, Range>
): Timeline {
  const touching = timeline.segments.filter(
    (s) => s.sourceEndMs >= range.startMs && s.sourceStartMs <= range.endMs
  )
  const rest = timeline.segments.filter((s) => !touching.includes(s))
  const template = touching[0] ?? timeline.segments[0]
  const merged: TimelineSegment = {
    ...(template ?? { mediaFileId: "", segmentIndex: 0 }),
    id: undefined,
    sourceStartMs: Math.min(
      range.startMs,
      ...touching.map((s) => s.sourceStartMs)
    ),
    sourceEndMs: Math.max(range.endMs, ...touching.map((s) => s.sourceEndMs)),
    outputStartMs: 0,
    outputEndMs: 0,
    removedBeforeReason: touching[0]?.removedBeforeReason ?? null,
  }
  return finalize(
    timeline,
    [...rest, merged],
    retagDecisions(timeline.decisions, detectionRanges, range, "keep", "user")
  )
}

/** Cut [startMs, endMs] again: split it out of the segments it overlaps. */
export function cutRangeInTimeline(
  timeline: Timeline,
  range: Range,
  detectionRanges: ReadonlyMap<string, Range>
): Timeline {
  const segments = timeline.segments.flatMap((s) => {
    if (s.sourceEndMs <= range.startMs || s.sourceStartMs >= range.endMs) {
      return [s]
    }
    const parts: TimelineSegment[] = []
    if (s.sourceStartMs < range.startMs) {
      parts.push({ ...s, id: undefined, sourceEndMs: range.startMs })
    }
    if (s.sourceEndMs > range.endMs) {
      parts.push({ ...s, id: undefined, sourceStartMs: range.endMs })
    }
    return parts
  })
  return finalize(
    timeline,
    segments,
    retagDecisions(timeline.decisions, detectionRanges, range, "remove", "auto")
  )
}
