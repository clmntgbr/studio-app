"use client"

import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

export const DETECTION_LEVELS = [
  { id: "gentle", label: "Low" },
  { id: "standard", label: "Moderate" },
  { id: "aggressive", label: "Aggressive" },
  { id: "very_aggressive", label: "Very aggressive" },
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
  const thresholdDb =
    value.silenceThresholdDb || DEFAULT_MANUAL_THRESHOLD_DB

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <SwitchRow
          id="silence-enabled"
          label="Silence"
          checked={value.silenceEnabled}
          disabled={disabled}
          onCheckedChange={(silenceEnabled) => onChange({ silenceEnabled })}
        />
        <SwitchRow
          id="fillers-enabled"
          label="Fillers"
          checked={value.fillersEnabled}
          disabled={disabled}
          onCheckedChange={(fillersEnabled) => onChange({ fillersEnabled })}
        />
        <SwitchRow
          id="repetitions-enabled"
          label="Repetitions"
          checked={value.repetitionsEnabled}
          disabled={disabled}
          onCheckedChange={(repetitionsEnabled) =>
            onChange({ repetitionsEnabled })
          }
        />
        {showFalseStarts ? (
          <SwitchRow
            id="false-starts-enabled"
            label="False starts"
            checked={value.falseStartsEnabled}
            disabled={disabled}
            onCheckedChange={(falseStartsEnabled) =>
              onChange({ falseStartsEnabled })
            }
          />
        ) : null}
      </div>

      <section className={cn("space-y-3", off && "opacity-50")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-semibold">
            Silence threshold
            {value.thresholdMode === "manual" ? (
              <span className="text-(--tl-orange-text) ms-2 font-semibold tabular-nums">
                {thresholdDb} dB
              </span>
            ) : null}
          </h4>
          <div className="flex rounded-full border border-(--tl-surface-border) bg-(--tl-surface) p-0.5 text-xs font-medium">
            <button
              type="button"
              disabled={off}
              className={cn(
                "rounded-full px-3 py-1 transition-colors",
                value.thresholdMode === "auto"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() => onChange({ thresholdMode: "auto" })}
            >
              Auto
            </button>
            <button
              type="button"
              disabled={off}
              className={cn(
                "rounded-full px-3 py-1 transition-colors",
                value.thresholdMode === "manual"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              )}
              onClick={() =>
                onChange({
                  thresholdMode: "manual",
                  silenceThresholdDb:
                    value.silenceThresholdDb || DEFAULT_MANUAL_THRESHOLD_DB,
                })
              }
            >
              Manual
            </button>
          </div>
        </div>

        <ThresholdWaveform
          mode={value.thresholdMode}
          thresholdRatio={
            value.thresholdMode === "manual"
              ? (thresholdDb - MANUAL_THRESHOLD_DB.min) /
                (MANUAL_THRESHOLD_DB.max - MANUAL_THRESHOLD_DB.min)
              : 0.45
          }
        />

        {value.thresholdMode === "auto" ? (
          <>
            <p className="text-muted-foreground text-xs">
              Measures each file&apos;s noise floor and picks its own threshold.
              Switch to Manual to set one dB value for the whole project.
            </p>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="detection-level">Detection level</Label>
                <span className="text-(--tl-orange-text) text-xs font-medium">
                  {DETECTION_LEVELS[detectionIndex]?.label}
                </span>
              </div>
              <input
                id="detection-level"
                type="range"
                min={0}
                max={DETECTION_LEVELS.length - 1}
                step={1}
                value={detectionIndex}
                disabled={off}
                className="accent-primary w-full"
                onChange={(event) =>
                  onChange({
                    detectionLevel:
                      DETECTION_LEVELS[Number(event.target.value)]?.id ??
                      "aggressive",
                  })
                }
              />
              <div className="text-muted-foreground grid grid-cols-4 gap-1 text-center text-[10px]">
                {DETECTION_LEVELS.map((level) => (
                  <span
                    key={level.id}
                    className={cn(
                      level.id === value.detectionLevel &&
                        "text-foreground font-medium"
                    )}
                  >
                    {level.label}
                  </span>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">
                More aggressive removes more ambient noise with the silences.
              </p>
            </div>
          </>
        ) : (
          <>
            <input
              id="manual-threshold"
              type="range"
              min={MANUAL_THRESHOLD_DB.min}
              max={MANUAL_THRESHOLD_DB.max}
              step={MANUAL_THRESHOLD_DB.step}
              value={thresholdDb}
              disabled={off}
              className="accent-primary w-full"
              onChange={(event) =>
                onChange({ silenceThresholdDb: Number(event.target.value) })
              }
            />
            <div className="text-muted-foreground flex justify-between text-[10px]">
              <span>Very sensitive</span>
              <span>Less sensitive</span>
            </div>
            <p className="text-muted-foreground text-xs">
              One threshold for the whole project. Closer to 0 dB cuts more;
              drag the cursor to tune.
            </p>
          </>
        )}
      </section>

      <section className={cn("space-y-3", off && "opacity-50")}>
        <h4 className="text-sm font-semibold">Padding around speech</h4>
        <PaddingWaveform
          beforeRatio={value.paddingBeforeMs / PADDING_BEFORE.max}
          afterRatio={value.paddingAfterMs / PADDING_AFTER.max}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <LabeledSlider
            id="padding-before"
            label="Before"
            valueLabel={formatSilenceSeconds(value.paddingBeforeMs)}
            min={PADDING_BEFORE.min}
            max={PADDING_BEFORE.max}
            step={PADDING_BEFORE.step}
            value={value.paddingBeforeMs}
            disabled={off}
            leftHint="Minimal"
            rightHint="Generous"
            onChange={(paddingBeforeMs) => onChange({ paddingBeforeMs })}
          />
          <LabeledSlider
            id="padding-after"
            label="After"
            valueLabel={formatSilenceSeconds(value.paddingAfterMs)}
            min={PADDING_AFTER.min}
            max={PADDING_AFTER.max}
            step={PADDING_AFTER.step}
            value={value.paddingAfterMs}
            disabled={off}
            leftHint="Minimal"
            rightHint="Generous"
            onChange={(paddingAfterMs) => onChange({ paddingAfterMs })}
          />
        </div>
        <p className="text-muted-foreground text-xs">
          Breath kept on each side of a segment so the first and last syllables
          are not clipped.
        </p>
      </section>

      <section className={cn("space-y-6", off && "opacity-50")}>
        <div className="space-y-3">
          <h4 className="text-sm font-semibold">
            Minimum silence{" "}
            <span className="text-(--tl-orange-text) tabular-nums">
              {formatSilenceSeconds(value.silenceMinDurationMs)}
            </span>
          </h4>
          <FilterWaveform kind="silence" />
          <LabeledSlider
            id="min-silence"
            label=""
            valueLabel=""
            min={MIN_SILENCE.min}
            max={MIN_SILENCE.max}
            step={MIN_SILENCE.step}
            value={value.silenceMinDurationMs}
            disabled={off}
            onChange={(silenceMinDurationMs) =>
              onChange({ silenceMinDurationMs })
            }
          />
          <p className="text-muted-foreground text-xs">
            Shorter silences are left as-is (or merged into longer gaps).
          </p>
        </div>

        <div className="space-y-3">
          <h4 className="text-sm font-semibold">
            Minimum speech{" "}
            <span className="text-(--tl-orange-text) tabular-nums">
              {formatSilenceSeconds(value.speechMinDurationMs)}
            </span>
          </h4>
          <FilterWaveform kind="speech" />
          <LabeledSlider
            id="min-speech"
            label=""
            valueLabel=""
            min={MIN_SPEECH.min}
            max={MIN_SPEECH.max}
            step={MIN_SPEECH.step}
            value={value.speechMinDurationMs}
            disabled={off}
            onChange={(speechMinDurationMs) =>
              onChange({ speechMinDurationMs })
            }
          />
          <p className="text-muted-foreground text-xs">
            Drops mouth noises mistaken for speech.
          </p>
        </div>
      </section>

      <section className={cn("space-y-2", disabled && "opacity-50")}>
        <LabeledSlider
          id="cut-context"
          label="Lead-in after cuts"
          valueLabel={formatSilenceSeconds(value.cutContextMs)}
          min={CUT_CONTEXT.min}
          max={CUT_CONTEXT.max}
          step={CUT_CONTEXT.step}
          value={value.cutContextMs}
          disabled={disabled}
          onChange={(cutContextMs) => onChange({ cutContextMs })}
        />
        <p className="text-muted-foreground text-xs">
          Starts the next keep this early into the previous gap. Large values
          can glue silences back and cancel cuts.
        </p>
      </section>
    </div>
  )
}

function SwitchRow({
  id,
  label,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string
  label: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id}>{label}</Label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}

function LabeledSlider({
  id,
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  disabled,
  leftHint,
  rightHint,
  onChange,
}: {
  id: string
  label: string
  valueLabel: string
  min: number
  max: number
  step: number
  value: number
  disabled?: boolean
  leftHint?: string
  rightHint?: string
  onChange: (value: number) => void
}) {
  return (
    <div className="space-y-1.5">
      {(label || valueLabel) && (
        <div className="flex items-center justify-between gap-3">
          {label ? <Label htmlFor={id}>{label}</Label> : <span />}
          {valueLabel ? (
            <span className="text-(--tl-orange-text) text-xs font-medium tabular-nums">
              {valueLabel}
            </span>
          ) : null}
        </div>
      )}
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        className="accent-primary w-full"
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {(leftHint || rightHint) && (
        <div className="text-muted-foreground flex justify-between text-[10px]">
          <span>{leftHint}</span>
          <span>{rightHint}</span>
        </div>
      )}
    </div>
  )
}

function ThresholdWaveform({
  mode,
  thresholdRatio,
}: {
  mode: "auto" | "manual"
  thresholdRatio: number
}) {
  const bars = [28, 52, 38, 70, 44, 18, 22, 60, 48, 72, 40, 16, 20, 55, 46, 68]
  const y = 12 + (1 - Math.min(1, Math.max(0, thresholdRatio))) * 52
  return (
    <svg
      viewBox="0 0 320 80"
      className="bg-(--tl-panel) h-20 w-full rounded-lg"
      aria-hidden
    >
      <defs>
        <pattern
          id="silence-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" className="fill-(--tl-hatch)" />
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="6"
            className="stroke-(--tl-hatch-stripe)"
            strokeWidth="1.5"
          />
        </pattern>
      </defs>
      {mode === "auto" ? (
        <>
          <rect x="8" y="8" width="70" height="64" fill="url(#silence-hatch)" />
          <rect
            x="170"
            y="8"
            width="55"
            height="64"
            fill="url(#silence-hatch)"
          />
        </>
      ) : null}
      {bars.map((h, i) => {
        const x = 12 + i * 18
        const mid = 40
        const silent = mode === "auto" && ((i >= 0 && i < 4) || (i >= 9 && i < 12))
        return (
          <rect
            key={i}
            x={x}
            y={mid - h / 2}
            width="10"
            height={h}
            rx="2"
            className={silent ? "fill-(--tl-bar-cut)" : "fill-primary"}
          />
        )
      })}
      <line
        x1="8"
        x2="312"
        y1={y}
        y2={y}
        className="stroke-primary"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
      <line
        x1="8"
        x2="312"
        y1={80 - y}
        y2={80 - y}
        className="stroke-primary"
        strokeWidth="1.5"
        strokeDasharray="4 4"
      />
    </svg>
  )
}

function PaddingWaveform({
  beforeRatio,
  afterRatio,
}: {
  beforeRatio: number
  afterRatio: number
}) {
  const before = 18 + beforeRatio * 36
  const after = 18 + afterRatio * 36
  return (
    <svg
      viewBox="0 0 320 72"
      className="bg-(--tl-panel) h-16 w-full rounded-lg"
      aria-hidden
    >
      <defs>
        <pattern
          id="pad-hatch"
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" className="fill-(--tl-hatch)" />
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="6"
            className="stroke-(--tl-hatch-stripe)"
            strokeWidth="1.5"
          />
        </pattern>
      </defs>
      <rect x="8" y="8" width="50" height="56" fill="url(#pad-hatch)" />
      <rect
        x={262}
        y="8"
        width="50"
        height="56"
        fill="url(#pad-hatch)"
      />
      <rect
        x={58}
        y="8"
        width={before}
        height="56"
        className="fill-(--tl-hatch)"
      />
      <rect
        x={262 - after}
        y="8"
        width={after}
        height="56"
        className="fill-(--tl-hatch)"
      />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const h = 24 + ((i * 17) % 28)
        return (
          <rect
            key={i}
            x={70 + before * 0.2 + i * 16}
            y={36 - h / 2}
            width="10"
            height={h}
            rx="2"
            className="fill-primary"
          />
        )
      })}
    </svg>
  )
}

function FilterWaveform({ kind }: { kind: "silence" | "speech" }) {
  return (
    <svg
      viewBox="0 0 320 64"
      className="bg-(--tl-panel) h-14 w-full rounded-lg"
      aria-hidden
    >
      <defs>
        <pattern
          id={`filter-hatch-${kind}`}
          width="6"
          height="6"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" className="fill-(--tl-hatch)" />
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="6"
            className="stroke-(--tl-hatch-stripe)"
            strokeWidth="1.5"
          />
        </pattern>
      </defs>
      {[40, 90, 150, 210, 260].map((x, i) => (
        <rect
          key={x}
          x={x}
          y={16}
          width={kind === "speech" && i === 2 ? 18 : 36}
          height={32}
          rx="3"
          className="fill-primary"
        />
      ))}
      <rect
        x={kind === "silence" ? 126 : 148}
        y="8"
        width={kind === "silence" ? 84 : 28}
        height="48"
        fill={`url(#filter-hatch-${kind})`}
      />
      <foreignObject
        x={kind === "silence" ? 130 : 100}
        y="18"
        width="120"
        height="28"
      >
        <div className="rounded-md border border-(--tl-surface-border) bg-(--tl-surface) px-2 py-1 text-center text-[10px] font-medium text-(--tl-fg)">
          {kind === "silence"
            ? "Silences merged"
            : "Short segments removed"}
        </div>
      </foreignObject>
    </svg>
  )
}
