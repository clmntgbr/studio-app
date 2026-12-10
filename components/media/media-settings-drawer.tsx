"use client"

import {
  VideoPlayer,
  type EditedPlaybackClock,
  type VideoPlayerRef,
} from "@/components/base/video-player/video-player"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import {
  DEFAULT_MANUAL_THRESHOLD_DB,
  SilenceSettingsPanel,
  type SilenceDraft,
} from "@/components/media/silence-settings-panel"
import { cn } from "@/lib/utils"
import { XIcon } from "lucide-react"
import {
  formatMasterSplit,
  parseMasterSplit,
  type MasterSplitMode,
} from "@/lib/media/master-split"
import type { Clip, MediaConfiguration } from "@/lib/media/types"
import {
  curatedPresets,
  formatLabel,
  isBlurFillEligible,
} from "@/lib/output-presets/format"
import type { OutputPreset } from "@/lib/output-presets/types"
import {
  WORKER_FONTS,
  type SubtitleStyle,
  type SubtitleStyleDraft,
} from "@/lib/subtitle-styles/types"
import { formatDurationSeconds } from "@/lib/utils"
import { useEffect, useMemo, useRef, useState } from "react"

function formatRange(startMs: number, endMs: number) {
  return `${formatDurationSeconds(startMs)} – ${formatDurationSeconds(endMs)}`
}

const FIELD_CLASS_NAME = "h-9 bg-background dark:bg-background"
const SELECT_CLASS_NAME =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-xs/relaxed outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 dark:bg-background"

type Draft = SilenceDraft & {
  burnSubtitles: boolean
  renderMaster: boolean
  blurFill: boolean
  outputPresetId: string | null
  subtitleStyleId: string | null
  splitMode: MasterSplitMode
  splitParts: number
  splitDurationMin: number
  // Karaoke look (persisted on subtitle_style)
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

function draftFrom(
  cfg: MediaConfiguration,
  style?: {
    fontFamily?: string | null
    fontSize?: number | null
    baseColor?: string | null
    highlightColor?: string | null
    outlineColor?: string | null
    outlineSize?: number | null
    wordsPerLine?: number | null
    uppercase?: boolean
    settings?: { verticalPercent?: number }
  } | null
): Draft {
  const split = parseMasterSplit(cfg.masterSplit)
  return {
    silenceEnabled: cfg.silenceEnabled,
    thresholdMode: cfg.thresholdMode === "manual" ? "manual" : "auto",
    silenceThresholdDb:
      cfg.silenceThresholdDb ?? DEFAULT_MANUAL_THRESHOLD_DB,
    detectionLevel: cfg.detectionLevel || "aggressive",
    paddingBeforeMs: cfg.paddingBeforeMs,
    paddingAfterMs: cfg.paddingAfterMs,
    silenceMinDurationMs: cfg.silenceMinDurationMs,
    speechMinDurationMs: cfg.speechMinDurationMs ?? 300,
    cutContextMs: cfg.cutContextMs ?? 250,
    fillersEnabled: cfg.fillersEnabled,
    repetitionsEnabled: cfg.repetitionsEnabled,
    falseStartsEnabled: cfg.falseStartsEnabled,
    burnSubtitles: cfg.burnSubtitles,
    renderMaster: cfg.renderMaster !== false,
    blurFill: !!cfg.blurFill,
    outputPresetId: cfg.outputPresetId ?? null,
    subtitleStyleId: cfg.subtitleStyleId ?? null,
    splitMode: split.mode,
    splitParts: split.parts,
    splitDurationMin: split.durationMin,
    fontFamily: style?.fontFamily || "DejaVu Sans",
    fontSize: style?.fontSize ?? 64,
    baseColor: style?.baseColor || "#FFFFFF",
    highlightColor: style?.highlightColor || "#FFE600",
    outlineColor: style?.outlineColor || "#000000",
    outlineSize: style?.outlineSize ?? 3,
    wordsPerLine: style?.wordsPerLine ?? 3,
    uppercase: style?.uppercase !== false,
    verticalPercent: style?.settings?.verticalPercent ?? 88,
  }
}

function silenceChanged(base: Draft, current: Draft) {
  return (
    current.silenceEnabled !== base.silenceEnabled ||
    current.thresholdMode !== base.thresholdMode ||
    current.silenceThresholdDb !== base.silenceThresholdDb ||
    current.detectionLevel !== base.detectionLevel ||
    current.paddingBeforeMs !== base.paddingBeforeMs ||
    current.paddingAfterMs !== base.paddingAfterMs ||
    current.silenceMinDurationMs !== base.silenceMinDurationMs ||
    current.speechMinDurationMs !== base.speechMinDurationMs ||
    current.cutContextMs !== base.cutContextMs ||
    current.fillersEnabled !== base.fillersEnabled ||
    current.repetitionsEnabled !== base.repetitionsEnabled ||
    current.falseStartsEnabled !== base.falseStartsEnabled
  )
}

function styleLookChanged(base: Draft, current: Draft) {
  return (
    current.fontFamily !== base.fontFamily ||
    current.fontSize !== base.fontSize ||
    current.baseColor !== base.baseColor ||
    current.highlightColor !== base.highlightColor ||
    current.outlineColor !== base.outlineColor ||
    current.outlineSize !== base.outlineSize ||
    current.wordsPerLine !== base.wordsPerLine ||
    current.uppercase !== base.uppercase ||
    current.verticalPercent !== base.verticalPercent
  )
}

export type MediaSettingsSavePayload = {
  patch: {
    silenceEnabled: boolean
    thresholdMode: string
    silenceThresholdDb: number | null
    detectionLevel: string
    paddingBeforeMs: number
    paddingAfterMs: number
    silenceMinDurationMs: number
    speechMinDurationMs: number
    cutContextMs: number
    fillersEnabled: boolean
    repetitionsEnabled: boolean
    falseStartsEnabled: boolean
    burnSubtitles: boolean
    renderMaster: boolean
    blurFill: boolean
    outputPresetId: string | null
    subtitleStyleId?: string | null
    masterSplit: string
  }
  subtitleStyle?: {
    id: string | null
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
  reanalyze: boolean
}

export function MediaSettingsDrawer({
  open,
  onOpenChange,
  onClose,
  config,
  saving,
  onSave,
  presets = [],
  subtitleStyle = null,
  clips = [],
  clipsLoading,
  clipsWaiting,
  clipsError,
  clipsToggling,
  onToggleClip,
  onOutputPresetPreview,
  onSubtitleStylePreview,
  clipVideoSrc = null,
  onClipPreviewStart,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Optional explicit close (backdrop click). Falls back to onOpenChange(false). */
  onClose?: () => void
  config: MediaConfiguration | null | undefined
  saving?: boolean
  onSave: (payload: MediaSettingsSavePayload) => void
  presets?: OutputPreset[]
  subtitleStyle?: SubtitleStyle | null
  clips?: Clip[]
  clipsLoading?: boolean
  clipsWaiting?: boolean
  clipsError?: string | null
  clipsToggling?: boolean
  onToggleClip?: (clipId: string, selected: boolean) => void
  /** Live-update the Watch crop preview without waiting for Save. */
  onOutputPresetPreview?: (presetId: string) => void
  /** Live-update Watch captions look while editing. */
  onSubtitleStylePreview?: (draft: SubtitleStyleDraft) => void
  /** Source video URL; each clip previews its own [start, end] range. */
  clipVideoSrc?: string | null
  /** A clip preview started playing (e.g. pause the main player). */
  onClipPreviewStart?: () => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  // One clip preview streams at a time: a preview that loses focus is
  // remounted (fresh, preload="none") so it releases its connection — the
  // dev server caps the browser at 6 concurrent streams per host.
  const [activeClipId, setActiveClipId] = useState<string | null>(null)
  const [clipResets, setClipResets] = useState<Record<string, number>>({})

  function onClipStart(clipId: string) {
    if (activeClipId && activeClipId !== clipId) {
      const previous = activeClipId
      setClipResets((prev) => ({
        ...prev,
        [previous]: (prev[previous] ?? 0) + 1,
      }))
    }
    setActiveClipId(clipId)
    onClipPreviewStart?.()
  }

  // Seed draft when the sheet opens; do not clobber edits on config/style refetch.
  useEffect(() => {
    if (!open) {
      setDraft(null)
      return
    }
    if (!config) return
    setDraft((prev) => {
      if (!prev) return draftFrom(config, subtitleStyle)
      if (
        subtitleStyle &&
        prev.subtitleStyleId !== subtitleStyle.id &&
        !styleLookChanged(draftFrom(config, null), prev)
      ) {
        return draftFrom(config, subtitleStyle)
      }
      return prev
    })
  }, [open, config, subtitleStyle])

  const current = draft ?? (config ? draftFrom(config, subtitleStyle) : null)
  const formatItems = useMemo(() => curatedPresets(presets), [presets])

  const dirty = useMemo(() => {
    if (!config || !current) return false
    return (
      JSON.stringify(draftFrom(config, subtitleStyle)) !==
      JSON.stringify(current)
    )
  }, [config, current, subtitleStyle])

  function update(next: Partial<Draft>) {
    if (saving || !current) return
    const merged = { ...current, ...next }
    setDraft(merged)
    if (
      onSubtitleStylePreview &&
      (next.fontFamily != null ||
        next.fontSize != null ||
        next.baseColor != null ||
        next.highlightColor != null ||
        next.outlineColor != null ||
        next.outlineSize != null ||
        next.wordsPerLine != null ||
        next.uppercase != null ||
        next.verticalPercent != null)
    ) {
      onSubtitleStylePreview({
        fontFamily: merged.fontFamily,
        fontSize: merged.fontSize,
        baseColor: merged.baseColor,
        highlightColor: merged.highlightColor,
        outlineColor: merged.outlineColor,
        outlineSize: merged.outlineSize,
        wordsPerLine: merged.wordsPerLine,
        uppercase: merged.uppercase,
        verticalPercent: merged.verticalPercent,
      })
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next && saving) return
    onOpenChange(next)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      if (saving) return
      onOpenChange(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, saving, onOpenChange])

  function save() {
    if (!config || !current || !dirty || saving) return
    const base = draftFrom(config, subtitleStyle)
    const needStyleUpsert =
      current.burnSubtitles &&
      (styleLookChanged(base, current) || !current.subtitleStyleId)
    onSave({
      patch: {
        silenceEnabled: current.silenceEnabled,
        thresholdMode: current.thresholdMode,
        silenceThresholdDb:
          current.thresholdMode === "manual"
            ? current.silenceThresholdDb
            : null,
        detectionLevel: current.detectionLevel,
        paddingBeforeMs: current.paddingBeforeMs,
        paddingAfterMs: current.paddingAfterMs,
        silenceMinDurationMs: current.silenceMinDurationMs,
        speechMinDurationMs: current.speechMinDurationMs,
        cutContextMs: current.cutContextMs,
        fillersEnabled: current.fillersEnabled,
        repetitionsEnabled: current.repetitionsEnabled,
        falseStartsEnabled: current.falseStartsEnabled,
        burnSubtitles: current.burnSubtitles,
        renderMaster: current.renderMaster,
        blurFill: current.blurFill,
        outputPresetId: current.outputPresetId,
        subtitleStyleId: current.subtitleStyleId,
        masterSplit: formatMasterSplit({
          mode: current.splitMode,
          parts: current.splitParts,
          durationMin: current.splitDurationMin,
        }),
      },
      subtitleStyle: needStyleUpsert
        ? {
            id: current.subtitleStyleId,
            fontFamily: current.fontFamily,
            fontSize: current.fontSize,
            baseColor: current.baseColor,
            highlightColor: current.highlightColor,
            outlineColor: current.outlineColor,
            outlineSize: current.outlineSize,
            wordsPerLine: current.wordsPerLine,
            uppercase: current.uppercase,
            verticalPercent: current.verticalPercent,
          }
        : undefined,
      reanalyze: silenceChanged(base, current),
    })
  }

  function close() {
    if (saving) return
    if (onClose) onClose()
    else onOpenChange(false)
  }

  return (
    <>
      {open ? (
        <button
          type="button"
          aria-label="Close settings"
          className="fixed inset-0 z-40 bg-black/50 supports-backdrop-filter:backdrop-blur-xs"
          onClick={close}
        />
      ) : null}
    <aside
      aria-hidden={!open}
      aria-label="Media settings"
      className={cn(
        "tl-theme fixed inset-y-0 right-0 z-50 flex h-svh w-[min(56rem,80vw)] flex-col border-l border-border bg-background text-foreground transition-transform duration-300 ease-out",
        open ? "translate-x-0" : "pointer-events-none translate-x-full"
      )}
    >
      <div className="flex h-full w-full flex-col gap-0">
        <div className="relative flex flex-col gap-1.5 border-b p-6 pe-14">
          <h2 className="font-heading text-sm font-medium text-foreground">
            Media settings
          </h2>
          <p className="text-xs/relaxed text-muted-foreground">
            Silence cuts, proposed clips, subtitles burn-in, and master split.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute top-4 end-4"
            disabled={!!saving}
            onClick={() => handleOpenChange(false)}
            aria-label="Close settings"
          >
            <XIcon />
          </Button>
        </div>

        {!current ? (
          <p className="text-muted-foreground px-6 py-8">Loading…</p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-auto px-6 py-8">
              <div className="grid grid-cols-1 gap-10 md:grid-cols-3">
                <div className="space-y-1">
                  <h3 className="font-semibold">Cuts</h3>
                  <p className="text-muted-foreground text-sm">
                    Silence detection, fillers, and padding around kept speech.
                  </p>
                </div>
                <div className="md:col-span-2">
                  <SilenceSettingsPanel
                    value={current}
                    disabled={!!saving}
                    showFalseStarts
                    onChange={update}
                  />
                </div>
              </div>

              <Separator className="my-10" />

              <div className="grid grid-cols-1 gap-10 md:grid-cols-3">
                <div className="space-y-1">
                  <h2 className="font-semibold">Clips</h2>
                  <p className="text-muted-foreground text-sm">
                    Proposed LLM clips. Check those to include when encoding.
                  </p>
                </div>
                <div className="flex flex-col gap-4 md:col-span-2">
                  {clipsError ? (
                    <p className="text-destructive text-sm">{clipsError}</p>
                  ) : null}
                  {clipsWaiting ? (
                    <p className="text-muted-foreground text-sm">
                      Waiting for LLM analysis…
                    </p>
                  ) : clipsLoading ? (
                    <p className="text-muted-foreground text-sm">Loading…</p>
                  ) : clips.length === 0 ? (
                    <p className="text-muted-foreground text-sm">No clips yet.</p>
                  ) : (
                    <ul className="divide-y rounded-md border">
                      {clips.map((c) => (
                        <li
                          key={c.id}
                          className="flex flex-col gap-3 px-4 py-3 text-sm"
                        >
                          <label className="flex cursor-pointer items-start justify-between gap-4">
                            <span className="flex min-w-0 items-start gap-3">
                              <input
                                type="checkbox"
                                className="accent-primary mt-1"
                                checked={c.selected}
                                disabled={!!clipsToggling || !onToggleClip}
                                onChange={(e) =>
                                  onToggleClip?.(c.id, e.target.checked)
                                }
                              />
                              <span className="min-w-0">
                                <span className="font-medium">
                                  {c.title || c.hook || "Clip"}
                                </span>
                                {c.hook && c.title ? (
                                  <span className="text-muted-foreground mt-1 block">
                                    {c.hook}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            <span className="text-muted-foreground shrink-0">
                              {formatRange(c.sourceStartMs, c.sourceEndMs)}
                              {c.score != null
                                ? ` · ${c.score.toFixed(2)}`
                                : ""}
                            </span>
                          </label>
                          {open && clipVideoSrc ? (
                            <ClipPreview
                              key={`${c.id}:${clipResets[c.id] ?? 0}`}
                              src={clipVideoSrc}
                              startMs={c.sourceStartMs}
                              endMs={c.sourceEndMs}
                              onStart={() => onClipStart(c.id)}
                            />
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <Separator className="my-10" />

              <div className="grid grid-cols-1 gap-10 md:grid-cols-3">
                <div className="space-y-1">
                  <h2 className="font-semibold">Output</h2>
                  <p className="text-muted-foreground text-sm">
                    Format for the right preview, burn-in, and master split.
                  </p>
                </div>
                <div className="flex flex-col gap-6 md:col-span-2">
                  <div className="space-y-2">
                    <Label>Output format</Label>
                    {formatItems.length === 0 ? (
                      <p className="text-muted-foreground text-sm">
                        Loading formats…
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {formatItems.map((preset) => {
                          const active = current.outputPresetId === preset.id
                          return (
                            <Button
                              key={preset.id}
                              type="button"
                              size="sm"
                              variant={active ? "default" : "outline"}
                              className="rounded-full"
                              disabled={!!saving}
                              title={`${preset.name} · ${preset.aspectRatio}`}
                              onClick={() => {
                                update({ outputPresetId: preset.id })
                                onOutputPresetPreview?.(preset.id)
                              }}
                            >
                              {formatLabel(preset)}
                            </Button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  <SwitchRow
                    id="render-master"
                    label="Render master"
                    checked={current.renderMaster}
                    disabled={!!saving}
                    onCheckedChange={(renderMaster) =>
                      update({ renderMaster })
                    }
                  />

                  {(() => {
                    const selected =
                      formatItems.find((p) => p.id === current.outputPresetId) ??
                      formatItems.find((p) => isBlurFillEligible(p))
                    const eligible = isBlurFillEligible(
                      formatItems.find((p) => p.id === current.outputPresetId)
                    )
                    const hasLandscape = formatItems.some((p) =>
                      isBlurFillEligible(p)
                    )
                    if (!hasLandscape) return null
                    return (
                      <div className="space-y-1">
                        <SwitchRow
                          id="blur-fill"
                          label="Fond flouté"
                          checked={current.blurFill && eligible}
                          disabled={!!saving || !eligible}
                          onCheckedChange={(blurFill) => {
                            if (!eligible) return
                            update({ blurFill })
                          }}
                        />
                        {!eligible ? (
                          <p className="text-muted-foreground text-xs">
                            Choisis un format paysage (ex.{" "}
                            {selected ? formatLabel(selected) : "Master"}) pour
                            activer le fond flouté.
                          </p>
                        ) : null}
                      </div>
                    )
                  })()}

                  <SwitchRow
                    id="burn-subtitles"
                    label="Burn SRT"
                    checked={current.burnSubtitles}
                    disabled={!!saving}
                    onCheckedChange={(burnSubtitles) =>
                      update({ burnSubtitles })
                    }
                  />

                  {current.burnSubtitles ? (
                    <div className="space-y-3 rounded-md border p-3">
                      <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                        Subtitle look
                      </p>
                      <div className="space-y-1.5">
                        <Label htmlFor="sub-font">Font</Label>
                        <select
                          id="sub-font"
                          className={SELECT_CLASS_NAME}
                          disabled={!!saving}
                          value={current.fontFamily}
                          style={{
                            fontFamily: `"${current.fontFamily}", sans-serif`,
                            fontWeight:
                              WORKER_FONTS.find((f) => f.id === current.fontFamily)
                                ?.weight ?? 400,
                          }}
                          onChange={(e) =>
                            update({ fontFamily: e.target.value })
                          }
                        >
                          {WORKER_FONTS.map((f) => (
                            <option
                              key={f.id}
                              value={f.id}
                              style={{
                                fontFamily: `"${f.id}", sans-serif`,
                                fontWeight: f.weight,
                              }}
                            >
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="sub-size">
                            Size ({current.fontSize})
                          </Label>
                          <Input
                            id="sub-size"
                            type="range"
                            min={24}
                            max={120}
                            step={2}
                            className={FIELD_CLASS_NAME}
                            disabled={!!saving}
                            value={current.fontSize}
                            onChange={(e) =>
                              update({ fontSize: Number(e.target.value) })
                            }
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="sub-words">
                            Words / line ({current.wordsPerLine})
                          </Label>
                          <Input
                            id="sub-words"
                            type="range"
                            min={2}
                            max={4}
                            step={1}
                            className={FIELD_CLASS_NAME}
                            disabled={!!saving}
                            value={current.wordsPerLine}
                            onChange={(e) =>
                              update({ wordsPerLine: Number(e.target.value) })
                            }
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="sub-vertical">
                          Vertical ({Math.round(current.verticalPercent)}% —
                          top→bottom)
                        </Label>
                        <Input
                          id="sub-vertical"
                          type="range"
                          min={5}
                          max={95}
                          step={1}
                          className={FIELD_CLASS_NAME}
                          disabled={!!saving}
                          value={current.verticalPercent}
                          onChange={(e) =>
                            update({
                              verticalPercent: Number(e.target.value),
                            })
                          }
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="sub-base">Base</Label>
                          <Input
                            id="sub-base"
                            type="color"
                            className={FIELD_CLASS_NAME}
                            disabled={!!saving}
                            value={current.baseColor}
                            onChange={(e) =>
                              update({ baseColor: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="sub-hi">Highlight</Label>
                          <Input
                            id="sub-hi"
                            type="color"
                            className={FIELD_CLASS_NAME}
                            disabled={!!saving}
                            value={current.highlightColor}
                            onChange={(e) =>
                              update({ highlightColor: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="sub-outline">Outline</Label>
                          <Input
                            id="sub-outline"
                            type="color"
                            className={FIELD_CLASS_NAME}
                            disabled={!!saving}
                            value={current.outlineColor}
                            onChange={(e) =>
                              update({ outlineColor: e.target.value })
                            }
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="sub-outline-size">
                          Outline size ({current.outlineSize})
                        </Label>
                        <Input
                          id="sub-outline-size"
                          type="range"
                          min={0}
                          max={8}
                          step={1}
                          className={FIELD_CLASS_NAME}
                          disabled={!!saving}
                          value={current.outlineSize}
                          onChange={(e) =>
                            update({ outlineSize: Number(e.target.value) })
                          }
                        />
                      </div>
                      <SwitchRow
                        id="sub-uppercase"
                        label="Uppercase"
                        checked={current.uppercase}
                        disabled={!!saving}
                        onCheckedChange={(uppercase) => update({ uppercase })}
                      />
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    <Label>Master split</Label>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ["off", "Off"],
                          ["parts", "Parts"],
                          ["duration", "Duration"],
                        ] as const
                      ).map(([mode, label]) => (
                        <Button
                          key={mode}
                          type="button"
                          size="sm"
                          variant={
                            current.splitMode === mode ? "default" : "outline"
                          }
                          className="rounded-full"
                          disabled={!!saving}
                          onClick={() => update({ splitMode: mode })}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {current.splitMode === "parts" ? (
                    <div className="space-y-2">
                      <Label htmlFor="split-parts">Number of parts</Label>
                      <Input
                        id="split-parts"
                        type="number"
                        min={2}
                        max={50}
                        value={current.splitParts}
                        disabled={!!saving}
                        className={FIELD_CLASS_NAME}
                        onChange={(event) =>
                          update({
                            splitParts: Number(event.target.value) || 2,
                          })
                        }
                      />
                    </div>
                  ) : null}

                  {current.splitMode === "duration" ? (
                    <div className="space-y-2">
                      <Label htmlFor="split-duration">Max minutes / part</Label>
                      <Input
                        id="split-duration"
                        type="number"
                        min={1}
                        max={60}
                        value={current.splitDurationMin}
                        disabled={!!saving}
                        className={FIELD_CLASS_NAME}
                        onChange={(event) =>
                          update({
                            splitDurationMin: Number(event.target.value) || 1,
                          })
                        }
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="mt-auto flex flex-row items-center justify-end gap-2 border-t p-6">
              <Button
                type="button"
                variant="outline"
                disabled={!!saving}
                onClick={close}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!dirty || !!saving}
                onClick={save}
              >
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </aside>
    </>
  )
}

/**
 * Preview of one clip with the base VideoPlayer (same overlay controls).
 * An edited clock bounds its scrubber + time to the clip's [start, end]
 * range, and playback is pulled back to the start whenever it leaves it.
 */
function ClipPreview({
  src,
  startMs,
  endMs,
  onStart,
}: {
  src: string
  startMs: number
  endMs: number
  onStart?: () => void
}) {
  const playerRef = useRef<VideoPlayerRef>(null)
  const onStartRef = useRef(onStart)
  useEffect(() => {
    onStartRef.current = onStart
  }, [onStart])
  const start = startMs / 1000
  const end = endMs / 1000
  const lengthMs = Math.max(1, endMs - startMs)

  const clipClock = useMemo<EditedPlaybackClock>(
    () => ({
      durationMs: lengthMs,
      subscribe: (listener) => {
        const video = playerRef.current?.videoElement
        if (!video) return () => {}
        const emit = () => {
          const sourceMs = video.currentTime * 1000
          listener({
            sourceMs,
            outputMs: Math.min(lengthMs, Math.max(0, sourceMs - startMs)),
          })
        }
        emit()
        video.addEventListener("timeupdate", emit)
        video.addEventListener("seeked", emit)
        return () => {
          video.removeEventListener("timeupdate", emit)
          video.removeEventListener("seeked", emit)
        }
      },
      onSeekMs: (outputMs) => {
        const video = playerRef.current?.videoElement
        if (!video) return
        // Stay just inside the end so the range guard doesn't snap back.
        const offset = Math.min(lengthMs - 50, Math.max(0, outputMs))
        video.currentTime = (startMs + offset) / 1000
      },
    }),
    [startMs, lengthMs]
  )

  useEffect(() => {
    const video = playerRef.current?.videoElement
    if (!video) return
    const onTimeUpdate = () => {
      if (video.currentTime < end) return
      video.pause()
      video.currentTime = start
    }
    const keepInRange = () => {
      if (video.currentTime < start - 0.25 || video.currentTime >= end) {
        video.currentTime = start
      }
    }
    const onPlay = () => {
      keepInRange()
      onStartRef.current?.()
    }
    video.addEventListener("timeupdate", onTimeUpdate)
    video.addEventListener("play", onPlay)
    video.addEventListener("seeked", keepInRange)
    return () => {
      video.removeEventListener("timeupdate", onTimeUpdate)
      video.removeEventListener("play", onPlay)
      video.removeEventListener("seeked", keepInRange)
    }
  }, [start, end])

  return (
    <div className="ml-7 aspect-video w-[calc(100%-1.75rem)] max-w-md">
      <VideoPlayer
        ref={playerRef}
        src={`${src}#t=${start.toFixed(2)},${end.toFixed(2)}`}
        size="md"
        preload="none"
        className="size-full rounded-md"
        editedClock={clipClock}
      />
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


