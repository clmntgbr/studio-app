"use client"

import type { ReactNode } from "react"

import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

/** Titled settings group (no card chrome). */
export function SettingsBlock({
  title,
  aside,
  className,
  children,
}: {
  title: string
  aside?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section
      className={cn(
        // Separator from the previous group (none for the first one).
        "relative space-y-6 pt-10 before:absolute before:top-0 before:left-1/2 before:h-px before:w-1/3 before:-translate-x-1/2 before:bg-border first:pt-0 first:before:hidden",
        className
      )}
    >
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** Inset panel holding a small illustration. */
export function SettingsViz({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative flex h-20 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted px-4",
        className
      )}
    >
      {children}
    </div>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  disabled,
  onChange,
}: {
  options: readonly { value: T; label: string }[]
  value: T
  disabled?: boolean
  onChange: (value: T) => void
}) {
  return (
    <div className="inline-flex shrink-0 flex-wrap gap-1 rounded-lg border border-border bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={disabled}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
            value === o.value
              ? "bg-primary text-primary-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** On/off row (cut types). */
export function ToggleCard({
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
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border px-4 py-3.5",
        disabled && "cursor-default opacity-60"
      )}
    >
      <span className="text-sm font-medium">{label}</span>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </label>
  )
}

/** Label + description on the left, switch on the right. */
export function SettingSwitch({
  id,
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string
  label: string
  description?: ReactNode
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4",
        disabled && "opacity-50"
      )}
    >
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium">{label}</span>
        {description ? (
          <span className="block text-xs text-muted-foreground">
            {description}
          </span>
        ) : null}
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}

export function SettingHint({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>
  )
}
