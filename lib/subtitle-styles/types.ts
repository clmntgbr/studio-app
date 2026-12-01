export type SubtitleStyleSettings = {
  maxChars?: number
  pauseBreakMs?: number
  lastWordPadMs?: number
  animation?: string
  marginV?: number
  shadow?: number
  /** 0 = top, 100 = bottom */
  verticalPercent?: number
}

export type SubtitleStyle = {
  id: string
  name: string
  fontFamily?: string | null
  fontSize?: number | null
  baseColor?: string | null
  highlightColor?: string | null
  outlineColor?: string | null
  outlineSize?: number | null
  wordsPerLine?: number | null
  position?: string | null
  uppercase: boolean
  settings: SubtitleStyleSettings
  createdAt: string
}

export type SubtitleStylePatch = {
  name?: string
  fontFamily?: string
  fontSize?: number
  baseColor?: string
  highlightColor?: string
  outlineColor?: string
  outlineSize?: number
  wordsPerLine?: number
  position?: string
  uppercase?: boolean
  settings?: SubtitleStyleSettings
}

/** Fonts installed on the render worker (ttf-dejavu). */
export const WORKER_FONTS = [
  { id: "DejaVu Sans", label: "DejaVu Sans" },
  { id: "DejaVu Serif", label: "DejaVu Serif" },
  { id: "DejaVu Sans Mono", label: "DejaVu Sans Mono" },
] as const

export const DEFAULT_SUBTITLE_STYLE: Omit<SubtitleStyle, "id" | "createdAt"> = {
  name: "Default",
  fontFamily: "DejaVu Sans",
  fontSize: 64,
  baseColor: "#FFFFFF",
  highlightColor: "#FFE600",
  outlineColor: "#000000",
  outlineSize: 3,
  wordsPerLine: 3,
  position: "bottom",
  uppercase: true,
  settings: {
    verticalPercent: 88,
    maxChars: 28,
    pauseBreakMs: 350,
    lastWordPadMs: 120,
    animation: "pop",
    marginV: 80,
    shadow: 1,
  },
}

/** Draft fields edited in Media Settings (Watch preview + persist). */
export type SubtitleStyleDraft = {
  fontFamily: string
  fontSize: number
  baseColor: string
  highlightColor: string
  outlineColor: string
  outlineSize: number
  wordsPerLine: number
  uppercase: boolean
  verticalPercent: number
}

export function draftFromSubtitleStyle(
  style?: SubtitleStyle | null
): SubtitleStyleDraft {
  return {
    fontFamily: style?.fontFamily || DEFAULT_SUBTITLE_STYLE.fontFamily!,
    fontSize: style?.fontSize ?? DEFAULT_SUBTITLE_STYLE.fontSize!,
    baseColor: style?.baseColor || DEFAULT_SUBTITLE_STYLE.baseColor!,
    highlightColor:
      style?.highlightColor || DEFAULT_SUBTITLE_STYLE.highlightColor!,
    outlineColor: style?.outlineColor || DEFAULT_SUBTITLE_STYLE.outlineColor!,
    outlineSize: style?.outlineSize ?? DEFAULT_SUBTITLE_STYLE.outlineSize!,
    wordsPerLine: style?.wordsPerLine ?? DEFAULT_SUBTITLE_STYLE.wordsPerLine!,
    uppercase: style?.uppercase !== false,
    verticalPercent:
      style?.settings?.verticalPercent ??
      DEFAULT_SUBTITLE_STYLE.settings.verticalPercent!,
  }
}

export function cueLayoutFromStyle(
  style?: SubtitleStyle | null,
  draft?: Partial<SubtitleStyleDraft> | null
) {
  const base = draftFromSubtitleStyle(style)
  const merged = { ...base, ...draft }
  return {
    wordsPerLine: merged.wordsPerLine,
    maxChars: style?.settings?.maxChars ?? DEFAULT_SUBTITLE_STYLE.settings.maxChars!,
    pauseBreakMs:
      style?.settings?.pauseBreakMs ??
      DEFAULT_SUBTITLE_STYLE.settings.pauseBreakMs!,
    lastWordPadMs:
      style?.settings?.lastWordPadMs ??
      DEFAULT_SUBTITLE_STYLE.settings.lastWordPadMs!,
    uppercase: merged.uppercase,
  }
}
