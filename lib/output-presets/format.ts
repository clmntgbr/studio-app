import type { OutputPreset } from "./types"

export type FormatFamily = "original" | "landscape" | "portrait" | "square" | "audio" | "other"

export function formatFamily(preset: OutputPreset): FormatFamily {
  if (preset.videoCodec === "none" || (preset.width === 0 && preset.height === 0)) {
    return "audio"
  }
  if (preset.aspectRatio === "16:9") return "landscape"
  if (preset.aspectRatio === "9:16" || preset.aspectRatio === "4:5") return "portrait"
  if (preset.aspectRatio === "1:1") return "square"
  return "other"
}

/** Human chip label — prefer the preset name so profiles stay distinct. */
export function formatLabel(preset: OutputPreset): string {
  const name = preset.name.trim()
  if (name) return name
  const family = formatFamily(preset)
  switch (family) {
    case "audio":
      return "Audio"
    case "landscape":
      return preset.cropMode === "none" ? "Paysage / Original" : "Paysage"
    case "portrait":
      return "Vertical"
    case "square":
      return "Carré"
    default:
      return "Format"
  }
}

export function previewAspectStyle(
  preset: OutputPreset | null,
  mediaWidth?: number | null,
  mediaHeight?: number | null
): { aspectRatio: string; objectFit: "contain" | "cover" } {
  if (!preset) {
    return { aspectRatio: "16 / 9", objectFit: "contain" }
  }
  if (formatFamily(preset) === "audio") {
    return { aspectRatio: "16 / 9", objectFit: "contain" }
  }
  if (preset.cropMode === "none" && mediaWidth && mediaHeight) {
    return {
      aspectRatio: `${mediaWidth} / ${mediaHeight}`,
      objectFit: "contain",
    }
  }
  if (preset.width > 0 && preset.height > 0) {
    return {
      aspectRatio: `${preset.width} / ${preset.height}`,
      objectFit: preset.cropMode === "none" ? "contain" : "cover",
    }
  }
  const [w, h] = preset.aspectRatio.split(":").map(Number)
  if (w > 0 && h > 0) {
    return {
      aspectRatio: `${w} / ${h}`,
      objectFit: preset.cropMode === "none" ? "contain" : "cover",
    }
  }
  return { aspectRatio: "16 / 9", objectFit: "contain" }
}

/** Prefer Master / none-crop landscape, else first landscape, else first preset. */
export function pickDefaultPreset(
  presets: OutputPreset[],
  mediaWidth?: number | null,
  mediaHeight?: number | null
): OutputPreset | null {
  if (!presets.length) return null

  const isPortrait =
    mediaWidth != null &&
    mediaHeight != null &&
    mediaHeight > mediaWidth

  const noneCrop = presets.filter((p) => p.cropMode === "none" && formatFamily(p) !== "audio")
  if (isPortrait) {
    const vertical =
      presets.find((p) => formatFamily(p) === "portrait") ??
      noneCrop.find((p) => formatFamily(p) === "portrait")
    if (vertical) return vertical
  }

  const master = noneCrop.find(
    (p) =>
      p.name.toLowerCase().includes("master") ||
      formatFamily(p) === "landscape"
  )
  if (master) return master

  return (
    presets.find((p) => formatFamily(p) === "landscape") ??
    presets.find((p) => formatFamily(p) !== "audio") ??
    presets[0]
  )
}

export function renderKindForPreset(preset: OutputPreset): string {
  return formatFamily(preset) === "audio" ? "audio" : "master"
}

/** Matches API EffectiveCropMode: letterbox landscape + crop none. */
export function isBlurFillEligible(preset: OutputPreset | null | undefined): boolean {
  if (!preset) return false
  if (preset.cropMode !== "none") return false
  if (preset.width > 0 && preset.height > 0) {
    return preset.width > preset.height
  }
  return formatFamily(preset) === "landscape"
}

/**
 * One-click chips: Master + named profiles + one vertical + audio.
 * Skips near-duplicates (e.g. Short vertical when Vertical 9:16 exists).
 */
export function curatedPresets(presets: OutputPreset[]): OutputPreset[] {
  const out: OutputPreset[] = []
  const seen = new Set<string>()

  const push = (p?: OutputPreset) => {
    if (!p || seen.has(p.id)) return
    seen.add(p.id)
    out.push(p)
  }

  const byName = (needle: string) =>
    presets.find((p) => p.name.toLowerCase().includes(needle))

  push(
    byName("master") ??
      presets.find(
        (p) => p.cropMode === "none" && formatFamily(p) === "landscape"
      )
  )

  for (const needle of ["youtube", "podcast", "vlog"] as const) {
    push(byName(needle))
  }

  push(
    presets.find(
      (p) =>
        formatFamily(p) === "portrait" &&
        p.name.toLowerCase().includes("vertical") &&
        !p.name.toLowerCase().includes("short")
    ) ?? presets.find((p) => formatFamily(p) === "portrait")
  )

  push(presets.find((p) => formatFamily(p) === "square"))
  push(presets.find((p) => formatFamily(p) === "audio"))

  return out
}
