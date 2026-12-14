"use client"

import type { ReactNode } from "react"

import { Label } from "@/components/ui/label"
import { Slider, thumbCenter } from "@/components/ui/slider"
import { cn } from "@/lib/utils"

/** Up to this many steps, each step gets a dot on the track. */
const MAX_MARKED_STEPS = 10

/**
 * Settings slider: label + live value on top, step dots on
 * discrete scales, then either one label per step (`stepLabels`, current one
 * highlighted) or scale hints, and an optional `hint` line.
 */
export function ValueSlider({
  id,
  label,
  valueLabel,
  min,
  max,
  step = 1,
  value,
  disabled,
  hints,
  stepLabels,
  format = String,
  hint,
  className,
  onValueChange,
}: {
  id: string
  label?: ReactNode
  /** Shown top-right; defaults to `format(value)`. Pass `null` to hide. */
  valueLabel?: ReactNode | null
  min: number
  max: number
  step?: number
  value: number
  disabled?: boolean
  /** Labels spread under the track (e.g. min / mid / max). */
  hints?: ReactNode[]
  /** One label per step, aligned under its dot; replaces `hints`. */
  stepLabels?: ReactNode[]
  format?: (value: number) => ReactNode
  /** Help text under the slider. */
  hint?: ReactNode
  className?: string
  onValueChange: (value: number) => void
}) {
  const shownValue = valueLabel === undefined ? format(value) : valueLabel
  const stepCount = step > 0 ? Math.round((max - min) / step) : 0
  const steps =
    stepCount > 0 && stepCount <= MAX_MARKED_STEPS
      ? Array.from({ length: stepCount + 1 }, (_, i) => min + i * step)
      : undefined

  return (
    <div className={cn("flex w-full flex-col gap-3", className)}>
      {label || shownValue != null ? (
        <div className="flex items-baseline justify-between gap-4">
          {label ? (
            <Label htmlFor={id} className="text-sm font-medium">
              {label}
            </Label>
          ) : (
            <span />
          )}
          {shownValue != null ? (
            <span className="text-sm text-muted-foreground tabular-nums">
              {shownValue}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="relative px-0.5">
        <Slider
          id={id}
          min={min}
          max={max}
          step={step}
          value={[value]}
          disabled={disabled}
          aria-label={typeof label === "string" ? label : undefined}
          marks={steps}
          onValueChange={([next]) => {
            if (next !== undefined && next !== value) onValueChange(next)
          }}
        />
      </div>

      {steps && stepLabels?.length === steps.length ? (
        <div className="relative mx-0.5 h-4 text-xs">
          {steps.map((stepValue, index) => {
            const pct = ((stepValue - min) / (max - min)) * 100
            const last = index === steps.length - 1
            return (
              <span
                key={stepValue}
                className={cn(
                  "absolute top-0 whitespace-nowrap transition-colors",
                  index === 0
                    ? "left-0"
                    : last
                      ? "right-0"
                      : "-translate-x-1/2",
                  stepValue === value
                    ? "text-foreground"
                    : "text-muted-foreground"
                )}
                style={
                  index === 0 || last ? undefined : { left: thumbCenter(pct) }
                }
              >
                {stepLabels[index]}
              </span>
            )
          })}
        </div>
      ) : hints?.length ? (
        <div className="flex justify-between gap-2 px-0.5 text-xs text-muted-foreground">
          {hints.map((hint, index) => (
            <span
              key={index}
              className={cn(
                index > 0 && index === hints.length - 1 && "text-right",
                index > 0 && index < hints.length - 1 && "text-center"
              )}
            >
              {hint}
            </span>
          ))}
        </div>
      ) : null}

      {hint ? (
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}
