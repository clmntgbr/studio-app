import type { TimelineSegment } from "@/lib/timeline/types"
import type { TranscriptWord } from "@/lib/transcript/types"

/** Matches studio-api `subtitles.DefaultStyle` layout (overridable from Settings). */
export type CueLayout = {
  wordsPerLine: number
  maxChars: number
  pauseBreakMs: number
  lastWordPadMs: number
  uppercase: boolean
}

export const DEFAULT_CUE_LAYOUT: CueLayout = {
  wordsPerLine: 3,
  maxChars: 28,
  pauseBreakMs: 350,
  lastWordPadMs: 120,
  uppercase: true,
}

export type SubtitleWord = {
  text: string
  startMs: number
  endMs: number
}

export type SubtitleCue = {
  startMs: number
  endMs: number
  words: SubtitleWord[]
}

type KeptWord = {
  text: string
  sourceStartMs: number
  sourceEndMs: number
}

/** Keep only words that overlap timeline KEEP segments; times stay in source ms. */
export function keepWordsOnTimeline(
  words: TranscriptWord[],
  segments: TimelineSegment[],
  layout: CueLayout = DEFAULT_CUE_LAYOUT
): KeptWord[] {
  if (!words.length || !segments.length) return []
  const segs = [...segments].sort((a, b) => a.sourceStartMs - b.sourceStartMs)
  const out: KeptWord[] = []
  for (const w of words) {
    let text = w.text?.trim() ?? ""
    if (!text || w.sourceEndMs <= w.sourceStartMs) continue
    if (layout.uppercase) text = text.toUpperCase()
    for (const s of segs) {
      if (w.sourceEndMs <= s.sourceStartMs) break
      if (w.sourceStartMs >= s.sourceEndMs) continue
      const start = Math.max(w.sourceStartMs, s.sourceStartMs)
      const end = Math.min(w.sourceEndMs, s.sourceEndMs)
      if (end > start) {
        out.push({ text, sourceStartMs: start, sourceEndMs: end })
      }
    }
  }
  out.sort((a, b) =>
    a.sourceStartMs === b.sourceStartMs
      ? a.sourceEndMs - b.sourceEndMs
      : a.sourceStartMs - b.sourceStartMs
  )
  return out
}

function endsWithPunct(text: string) {
  return /[.!?…]$/.test(text)
}

/** Group kept words into caption lines (same rules as render ASS). */
export function buildSubtitleCues(
  words: KeptWord[],
  layout: CueLayout = DEFAULT_CUE_LAYOUT
): SubtitleCue[] {
  if (!words.length) return []
  const { wordsPerLine, maxChars, pauseBreakMs, lastWordPadMs } = layout
  const lines: KeptWord[][] = []
  let cur: KeptWord[] = []
  const flush = () => {
    if (!cur.length) return
    lines.push(cur)
    cur = []
  }
  for (const w of words) {
    if (!cur.length) {
      cur = [w]
      continue
    }
    const prev = cur[cur.length - 1]!
    const gap = w.sourceStartMs - prev.sourceEndMs
    const nextLen =
      cur.reduce((n, x) => n + x.text.length, 0) + cur.length + w.text.length
    const preferBreak = gap >= pauseBreakMs || endsWithPunct(prev.text)
    if (
      cur.length >= wordsPerLine ||
      nextLen > maxChars ||
      (preferBreak && cur.length >= 2)
    ) {
      flush()
      cur = [w]
      continue
    }
    cur.push(w)
  }
  flush()

  return lines.map((line, li) => {
    const nextStart =
      li + 1 < lines.length ? lines[li + 1]![0]!.sourceStartMs : null
    let endMs = line[line.length - 1]!.sourceEndMs + lastWordPadMs
    if (nextStart != null && endMs > nextStart) endMs = nextStart
    return {
      startMs: line[0]!.sourceStartMs,
      endMs,
      words: line.map((w) => ({
        text: w.text,
        startMs: w.sourceStartMs,
        endMs: w.sourceEndMs,
      })),
    }
  })
}

export function cuesFromTranscriptAndTimeline(
  words: TranscriptWord[],
  segments: TimelineSegment[],
  layout: CueLayout = DEFAULT_CUE_LAYOUT
): SubtitleCue[] {
  return buildSubtitleCues(keepWordsOnTimeline(words, segments, layout), layout)
}

export function findCueAt(
  cues: SubtitleCue[],
  sourceMs: number
): SubtitleCue | null {
  for (const cue of cues) {
    if (sourceMs >= cue.startMs && sourceMs < cue.endMs) return cue
  }
  return null
}

/** Index of the karaoke-active word within a cue (matches ASS event highlighting). */
export function activeWordIndex(cue: SubtitleCue, sourceMs: number): number {
  const { words } = cue
  if (!words.length) return -1
  for (let i = 0; i < words.length; i++) {
    const start = words[i]!.startMs
    const end =
      i + 1 < words.length ? words[i + 1]!.startMs : cue.endMs
    if (sourceMs >= start && sourceMs < end) return i
  }
  if (sourceMs >= cue.startMs && sourceMs < cue.endMs) {
    return words.length - 1
  }
  return -1
}
