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

/**
 * Fonts available for burn-in (worker `FONTS_DIR`) and Watch preview.
 * Heavy OFL faces are preferred for karaoke; DejaVu remains the default.
 */
export const WORKER_FONTS = [
  { id: "DejaVu Sans", label: "DejaVu Sans", weight: 400 },
  { id: "DejaVu Serif", label: "DejaVu Serif", weight: 400 },
  { id: "DejaVu Sans Mono", label: "DejaVu Sans Mono", weight: 400 },
  { id: "Anton", label: "Anton", weight: 400 },
  { id: "Archivo Black", label: "Archivo Black", weight: 400 },
  { id: "Bebas Neue", label: "Bebas Neue", weight: 400 },
  { id: "Black Ops One", label: "Black Ops One", weight: 400 },
  { id: "Russo One", label: "Russo One", weight: 400 },
  { id: "Montserrat", label: "Montserrat Black", weight: 900 },
  { id: "Poppins", label: "Poppins Black", weight: 900 },
] as const

export type WorkerFontId = (typeof WORKER_FONTS)[number]["id"]

export function workerFontWeight(fontFamily: string): number {
  const hit = WORKER_FONTS.find((f) => f.id === fontFamily)
  return hit?.weight ?? 700
}

/** Google Fonts CSS2 URL for Watch overlay preview (OFL heavies only). */
export const CAPTION_GOOGLE_FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=Anton&family=Archivo+Black&family=Bebas+Neue&family=Black+Ops+One&family=Montserrat:wght@900&family=Poppins:wght@900&family=Russo+One&display=swap"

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
