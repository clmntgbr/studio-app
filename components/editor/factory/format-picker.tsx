"use client"

import {
  curatedPresets,
  formatFamily,
  formatLabel,
  isBlurFillEligible,
} from "@/lib/output-presets/format"
import type { OutputPreset } from "@/lib/output-presets/types"

function AspectGlyph({ preset }: { preset: OutputPreset }) {
  const family = formatFamily(preset)
  const box =
    family === "portrait"
      ? "h-5 w-3"
      : family === "square"
        ? "size-4"
        : family === "audio"
          ? "h-2 w-5"
          : "h-3 w-5"
  return (
    <span
      className={`inline-block rounded-[2px] border ${
        family === "portrait"
          ? "border-[#ff4d9a] bg-[#ff4d9a33]"
          : family === "audio"
            ? "border-[#5ce1ff] bg-[#5ce1ff33]"
            : "border-[#b8ff3c] bg-[#b8ff3c33]"
      } ${box}`}
      aria-hidden
    />
  )
}

export function FormatPicker({
  presets,
  selectedId,
  onSelect,
  disabled,
  blurFill,
  onBlurFillChange,
}: {
  presets: OutputPreset[]
  selectedId: string | null
  onSelect: (preset: OutputPreset) => void
  disabled?: boolean
  blurFill?: boolean
  onBlurFillChange?: (next: boolean) => void
}) {
  const items = curatedPresets(presets)
  const selected = items.find((p) => p.id === selectedId) ?? null
  const blurEligible = isBlurFillEligible(selected)
  const hasLandscape = items.some((p) => isBlurFillEligible(p))

  if (!items.length) {
    return (
      <p className="text-[11px] text-[#8b93a7]">Loading output formats…</p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="cf-label">Output format</div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((preset) => {
          const active = preset.id === selectedId
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(preset)}
              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-left text-[11px] transition ${
                active
                  ? "border-[#b8ff3c] bg-[#b8ff3c14] text-[#b8ff3c]"
                  : "border-[#232733] bg-[#12141a] text-[#8b93a7] hover:border-[#ff4d9a55] hover:text-[#f2f4f8]"
              }`}
              title={`${preset.name} · ${preset.width}×${preset.height} · ${preset.cropMode}`}
            >
              <AspectGlyph preset={preset} />
              <span className="flex flex-col leading-tight">
                <span className="tracking-wide">
                  {formatLabel(preset)}
                </span>
                <span className="text-[9px] opacity-70">
                  {preset.aspectRatio}
                  {preset.width > 0
                    ? ` · ${preset.width}×${preset.height}`
                    : ""}
                </span>
              </span>
            </button>
          )
        })}
      </div>
      {hasLandscape && onBlurFillChange ? (
        <label
          className={`flex items-start gap-2 border-t border-[#232733] pt-2 text-[11px] ${
            blurEligible
              ? "cursor-pointer text-[#f2f4f8]"
              : "cursor-not-allowed text-[#8b93a7]"
          }`}
        >
          <input
            type="checkbox"
            className="mt-0.5 accent-[#b8ff3c]"
            checked={!!blurFill && blurEligible}
            disabled={disabled || !blurEligible}
            onChange={(e) => onBlurFillChange(e.target.checked)}
          />
          <span>
            Fond flouté
            <span className="mt-0.5 block text-[10px] text-[#8b93a7]">
              {blurEligible
                ? "Bandes remplies avec un flou de la vidéo (export inclus)."
                : "Choisis d’abord un format paysage (Master / YouTube / Podcast / Vlog)."}
            </span>
          </span>
        </label>
      ) : null}
    </div>
  )
}
