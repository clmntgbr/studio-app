"use client"

import type { CSSProperties } from "react"

import { ValueSlider } from "@/components/base/value-slider"
import {
  Segmented,
  SettingHint,
  SettingsBlock,
  SettingsViz,
  ToggleCard,
} from "@/components/media/settings-ui"
import { cn } from "@/lib/utils"

export const DETECTION_LEVELS = [
  { id: "gentle", label: "Faible" },
  { id: "standard", label: "Modéré" },
  { id: "aggressive", label: "Agressif" },
  { id: "very_aggressive", label: "Très agressif" },
] as const

export const PADDING_BEFORE = { min: 0, max: 400, step: 10 }
export const PADDING_AFTER = { min: 0, max: 500, step: 10 }
export const MIN_SILENCE = { min: 100, max: 2000, step: 50 }
export const MIN_SPEECH = { min: 100, max: 2000, step: 50 }
export const CUT_CONTEXT = { min: 0, max: 15_000, step: 50 }
export const MANUAL_THRESHOLD_DB = { min: -60, max: -20, step: 1 }
export const DEFAULT_MANUAL_THRESHOLD_DB = -35

export type SilenceDraft = {
  silenceEnabled: boolean
  thresholdMode: "auto" | "manual"
  silenceThresholdDb: number
  detectionLevel: string
  paddingBeforeMs: number
  paddingAfterMs: number
  silenceMinDurationMs: number
  speechMinDurationMs: number
  cutContextMs: number
  fillersEnabled: boolean
  repetitionsEnabled: boolean
  falseStartsEnabled: boolean
}

export function formatSilenceSeconds(ms: number) {
  const s = ms / 1000
  return `${s.toFixed(s < 1 ? 2 : 1)} s`
}

/** Number of active cut types (for the nav summary). */
export function activeCutCount(value: SilenceDraft, showFalseStarts = true) {
  return [
    value.silenceEnabled,
    value.fillersEnabled,
    value.repetitionsEnabled,
    showFalseStarts && value.falseStartsEnabled,
  ].filter(Boolean).length
}

// Deterministic pseudo-waveform for the threshold illustration.
const BARS = Array.from({ length: 64 }, (_, i) => {
  const v = Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.43))
  const silent = (i > 14 && i < 20) || (i > 38 && i < 45) || i > 58
  return silent ? 0.06 + v * 0.08 : 0.25 + v * 0.75
})

const HATCH: CSSProperties = {
  backgroundColor: "var(--tl-hatch)",
  backgroundImage:
    "repeating-linear-gradient(135deg, var(--tl-hatch-stripe) 0 2px, transparent 2px 6px)",
}

export function SilenceSettingsPanel({
  value,
  disabled,
  showFalseStarts,
  onChange,
}: {
  value: SilenceDraft
  disabled?: boolean
  showFalseStarts?: boolean
  onChange: (patch: Partial<SilenceDraft>) => void
}) {
  const off = disabled || !value.silenceEnabled
  const detectionIndex = Math.max(
    0,
    DETECTION_LEVELS.findIndex((l) => l.id === value.detectionLevel)
  )
  const thresholdDb = value.silenceThresholdDb || DEFAULT_MANUAL_THRESHOLD_DB
  // Height (0..1) under which the illustration's bars count as silence.
  const threshold =
    value.thresholdMode === "manual"
      ? 0.08 +
        ((thresholdDb - MANUAL_THRESHOLD_DB.min) /
          (MANUAL_THRESHOLD_DB.max - MANUAL_THRESHOLD_DB.min)) *
          0.5
      : 0.12 + detectionIndex * 0.1
  const beforeRatio = value.paddingBeforeMs / PADDING_BEFORE.max
  const afterRatio = value.paddingAfterMs / PADDING_AFTER.max

  const toggles: {
    id: string
    label: string
    key:
      | "silenceEnabled"
      | "fillersEnabled"
      | "repetitionsEnabled"
      | "falseStartsEnabled"
  }[] = [
    { id: "silence-enabled", label: "Silences", key: "silenceEnabled" },
    { id: "fillers-enabled", label: "Mots parasites", key: "fillersEnabled" },
    {
      id: "repetitions-enabled",
      label: "Répétitions",
      key: "repetitionsEnabled",
    },
    ...(showFalseStarts
      ? [
          {
            id: "false-starts-enabled",
            label: "Faux départs",
            key: "falseStartsEnabled" as const,
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-10">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {toggles.map((t) => (
          <ToggleCard
            key={t.id}
            id={t.id}
            label={t.label}
            checked={value[t.key]}
            disabled={disabled}
            onCheckedChange={(checked) => onChange({ [t.key]: checked })}
          />
        ))}
      </div>

      <div
        className={cn(
          "relative space-y-10 pt-10 before:absolute before:top-0 before:left-1/2 before:h-px before:w-1/3 before:-translate-x-1/2 before:bg-border",
          off && "opacity-50"
        )}
      >
        <SettingsBlock title="Seuil de silence">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-sm text-xs text-muted-foreground">
              {value.thresholdMode === "auto"
                ? "Mesure le bruit de fond de chaque fichier et choisit son propre seuil."
                : "Une seule valeur en dB pour tout le projet. Plus proche de 0 dB = plus de coupes."}
            </p>
            <Segmented
              options={[
                { value: "auto", label: "Auto" },
                { value: "manual", label: "Manuel" },
              ]}
              value={value.thresholdMode}
              disabled={off}
              onChange={(thresholdMode) => onChange({ thresholdMode })}
            />
          </div>
          <SettingsViz>
            <div className="flex h-14 w-full items-center gap-[3px]">
              {BARS.map((b, i) => (
                <div
                  key={i}
                  className={cn(
                    "flex-1 rounded-full transition-colors",
                    b < threshold ? "bg-(--tl-bar-cut)" : "bg-primary"
                  )}
                  style={{ height: `${b * 100}%` }}
                />
              ))}
            </div>
            <div
              className="pointer-events-none absolute inset-x-4 border-t border-dashed border-foreground/40 transition-[top]"
              style={{ top: `calc(50% - ${threshold * 28}px)` }}
            />
          </SettingsViz>
          {value.thresholdMode === "auto" ? (
            <ValueSlider
              id="detection-level"
              label="Niveau de détection"
              min={0}
              max={DETECTION_LEVELS.length - 1}
              step={1}
              value={detectionIndex}
              disabled={off}
              format={(index) => DETECTION_LEVELS[index]?.label}
              stepLabels={DETECTION_LEVELS.map((level) => level.label)}
              hint="Plus agressif = plus de bruit ambiant retiré avec les silences."
              onValueChange={(index) =>
                onChange({
                  detectionLevel: DETECTION_LEVELS[index]?.id ?? "aggressive",
                })
              }
            />
          ) : (
            <ValueSlider
              id="manual-threshold"
              label="Seuil"
              min={MANUAL_THRESHOLD_DB.min}
              max={MANUAL_THRESHOLD_DB.max}
              step={MANUAL_THRESHOLD_DB.step}
              value={thresholdDb}
              disabled={off}
              format={(db) => `${db} dB`}
              hints={["Très sensible", "Peu sensible"]}
              onValueChange={(silenceThresholdDb) =>
                onChange({ silenceThresholdDb })
              }
            />
          )}
        </SettingsBlock>

        <SettingsBlock title="Marge autour de la parole">
          <SettingsViz>
            <div className="flex h-12 w-full items-center">
              <div className="h-full flex-1 rounded" style={HATCH} />
              <div
                className="h-full bg-primary/25 transition-all"
                style={{ width: `${beforeRatio * 18}%` }}
              />
              <div className="flex h-full w-1/3 items-center gap-[3px] px-1">
                {BARS.slice(0, 14).map((b, i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-full bg-primary"
                    style={{ height: `${b * 100}%` }}
                  />
                ))}
              </div>
              <div
                className="h-full bg-primary/25 transition-all"
                style={{ width: `${afterRatio * 18}%` }}
              />
              <div className="h-full flex-1 rounded" style={HATCH} />
            </div>
          </SettingsViz>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <ValueSlider
              id="padding-before"
              label="Avant"
              min={PADDING_BEFORE.min}
              max={PADDING_BEFORE.max}
              step={PADDING_BEFORE.step}
              value={value.paddingBeforeMs}
              disabled={off}
              format={formatSilenceSeconds}
              hints={["Minimale", "Généreuse"]}
              onValueChange={(paddingBeforeMs) => onChange({ paddingBeforeMs })}
            />
            <ValueSlider
              id="padding-after"
              label="Après"
              min={PADDING_AFTER.min}
              max={PADDING_AFTER.max}
              step={PADDING_AFTER.step}
              value={value.paddingAfterMs}
              disabled={off}
              format={formatSilenceSeconds}
              hints={["Minimale", "Généreuse"]}
              onValueChange={(paddingAfterMs) => onChange({ paddingAfterMs })}
            />
          </div>
          <SettingHint>
            Respiration gardée de chaque côté pour ne pas couper les premières
            et dernières syllabes.
          </SettingHint>
        </SettingsBlock>

        <SettingsBlock title="Durées minimales">
          <div className="space-y-3">
            <SettingsViz>
              <div className="flex items-center gap-2">
                {[1, 0, 1, 0, 1].map((speech, i) =>
                  speech ? (
                    <div key={i} className="h-8 w-8 rounded bg-primary" />
                  ) : (
                    <div
                      key={i}
                      className="h-8 rounded border border-dashed border-muted-foreground/50 transition-all"
                      style={{
                        width: `${12 + (value.silenceMinDurationMs / 1000) * 60}px`,
                      }}
                    />
                  )
                )}
              </div>
            </SettingsViz>
            <ValueSlider
              id="min-silence"
              label="Silence minimum"
              min={MIN_SILENCE.min}
              max={MIN_SILENCE.max}
              step={MIN_SILENCE.step}
              value={value.silenceMinDurationMs}
              disabled={off}
              format={formatSilenceSeconds}
              hint="Les silences plus courts sont conservés tels quels (ou fusionnés dans des trous plus longs)."
              onValueChange={(silenceMinDurationMs) =>
                onChange({ silenceMinDurationMs })
              }
            />
          </div>
          <div className="space-y-3">
            <SettingsViz>
              <div className="flex items-center gap-2">
                {[32, 8, 32, 14, 32].map((w, i) => (
                  <div
                    key={i}
                    className={cn(
                      "h-8 rounded transition-opacity",
                      w * 20 < value.speechMinDurationMs
                        ? "border border-dashed border-muted-foreground/50 opacity-50"
                        : "bg-primary"
                    )}
                    style={{ width: w }}
                  />
                ))}
              </div>
            </SettingsViz>
            <ValueSlider
              id="min-speech"
              label="Parole minimum"
              min={MIN_SPEECH.min}
              max={MIN_SPEECH.max}
              step={MIN_SPEECH.step}
              value={value.speechMinDurationMs}
              disabled={off}
              format={formatSilenceSeconds}
              hint="Supprime les bruits de bouche pris pour de la parole."
              onValueChange={(speechMinDurationMs) =>
                onChange({ speechMinDurationMs })
              }
            />
          </div>
        </SettingsBlock>
      </div>

      <SettingsBlock title="Raccords">
        <ValueSlider
          id="cut-context"
          label="Amorce après coupe"
          min={CUT_CONTEXT.min}
          max={CUT_CONTEXT.max}
          step={CUT_CONTEXT.step}
          value={value.cutContextMs}
          disabled={disabled}
          format={formatSilenceSeconds}
          hint="Démarre le segment suivant un peu plus tôt dans le trou précédent. Trop élevé, ça peut annuler des coupes."
          onValueChange={(cutContextMs) => onChange({ cutContextMs })}
        />
      </SettingsBlock>
    </div>
  )
}
