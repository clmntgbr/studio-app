"use client"

import {
  VideoPlayer,
  type EditedPlaybackClock,
  type VideoPlayerRef,
} from "@/components/base/video-player/video-player"
import { ValueSlider } from "@/components/base/value-slider"
import {
  Segmented,
  SettingSwitch,
  SettingsBlock,
} from "@/components/media/settings-ui"
import {
  activeCutCount,
  DEFAULT_MANUAL_THRESHOLD_DB,
  SilenceSettingsPanel,
  type SilenceDraft,
} from "@/components/media/silence-settings-panel"
import { cn } from "@/lib/utils"
import { CheckIcon, XIcon } from "lucide-react"
import {
  formatMasterSplit,
  parseMasterSplit,
  type MasterSplitMode,
} from "@/lib/media/master-split"
import type { Clip, MediaConfiguration } from "@/lib/media/types"
import {
  curatedPresets,
  formatFamily,
  formatLabel,
  isBlurFillEligible,
  type FormatFamily,
} from "@/lib/output-presets/format"
import type { OutputPreset } from "@/lib/output-presets/types"
import {
  WORKER_FONTS,
  type SubtitleStyle,
  type SubtitleStyleDraft,
} from "@/lib/subtitle-styles/types"
import { formatDurationSeconds } from "@/lib/utils"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

function formatRange(startMs: number, endMs: number) {
  return `${formatDurationSeconds(startMs)} – ${formatDurationSeconds(endMs)}`
}

const SELECT_CLASS_NAME =
  "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50"

type SettingsSection = "cuts" | "clips" | "subtitles" | "output"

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
    silenceThresholdDb: cfg.silenceThresholdDb ?? DEFAULT_MANUAL_THRESHOLD_DB,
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

  const blurEligible = isBlurFillEligible(
    formatItems.find((p) => p.id === current?.outputPresetId)
  )

  function close() {
    if (saving) return
    if (onClose) onClose()
    else onOpenChange(false)
  }

  const selectedClips = clips.filter((c) => c.selected).length
  const selectedPreset = formatItems.find(
    (p) => p.id === current?.outputPresetId
  )
  const sections: { id: SettingsSection; label: string; sub: string }[] =
    current
      ? [
          {
            id: "cuts",
            label: "Coupes",
            sub: `${activeCutCount(current)} actives`,
          },
          {
            id: "clips",
            label: "Clips",
            sub: clipsWaiting
              ? "Analyse en cours…"
              : `${selectedClips}/${clips.length} retenus`,
          },
          {
            id: "subtitles",
            label: "Sous-titres",
            sub: current.burnSubtitles
              ? (WORKER_FONTS.find((f) => f.id === current.fontFamily)?.label ??
                current.fontFamily)
              : "Désactivés",
          },
          {
            id: "output",
            label: "Export",
            sub: selectedPreset ? formatLabel(selectedPreset) : "Format",
          },
        ]
      : []

  const sectionById = (id: SettingsSection) =>
    sections.find((x) => x.id === id) ?? { id, label: id, sub: "" }

  return (
    <>
      {open ? (
        <button
          type="button"
          aria-label="Fermer les réglages"
          className="fixed inset-0 z-40 bg-black/50 supports-backdrop-filter:backdrop-blur-xs"
          onClick={close}
        />
      ) : null}
      <aside
        aria-hidden={!open}
        aria-label="Réglages média"
        className={cn(
          "tl-theme settings-neutral fixed inset-y-0 right-0 z-50 flex h-svh w-[min(56rem,100vw)] flex-col border-l border-border bg-background text-foreground shadow-2xl transition-transform duration-300 ease-out md:w-[min(56rem,80vw)]",
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        )}
      >
        <button
          type="button"
          disabled={!!saving}
          onClick={() => handleOpenChange(false)}
          aria-label="Fermer les réglages"
          className="absolute top-3 right-3 z-10 rounded-md p-2 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-50"
        >
          <XIcon className="size-4" />
        </button>

        {!current ? (
          <p className="px-8 py-8 text-sm text-muted-foreground">Chargement…</p>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="space-y-14 p-5 pt-14 md:p-8 md:pt-14">
                <DrawerSection section={sectionById("cuts")}>
                  <div>
                    <SilenceSettingsPanel
                      value={current}
                      disabled={!!saving}
                      showFalseStarts
                      onChange={update}
                    />
                  </div>
                </DrawerSection>

                <DrawerSection section={sectionById("clips")}>
                  <div className="space-y-4">
                    {clipsError ? (
                      <p className="text-sm text-destructive">{clipsError}</p>
                    ) : null}
                    {clipsWaiting ? (
                      <EmptyState>Analyse LLM en cours…</EmptyState>
                    ) : clipsLoading ? (
                      <EmptyState>Chargement…</EmptyState>
                    ) : clips.length === 0 ? (
                      <EmptyState>
                        Aucun clip proposé pour l&apos;instant.
                      </EmptyState>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {clips.map((c) => (
                          <ClipCard
                            key={c.id}
                            clip={c}
                            disabled={!!clipsToggling || !onToggleClip}
                            onToggle={(selected) =>
                              onToggleClip?.(c.id, selected)
                            }
                            preview={
                              open && clipVideoSrc ? (
                                <ClipPreview
                                  key={`${c.id}:${clipResets[c.id] ?? 0}`}
                                  src={clipVideoSrc}
                                  startMs={c.sourceStartMs}
                                  endMs={c.sourceEndMs}
                                  onStart={() => onClipStart(c.id)}
                                />
                              ) : null
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </DrawerSection>

                <DrawerSection section={sectionById("subtitles")}>
                  <div className="space-y-10">
                    <SettingsBlock title="Incrustation">
                      <SettingSwitch
                        id="burn-subtitles"
                        label="Incruster les sous-titres"
                        description="Grave les sous-titres karaoké dans l'image."
                        checked={current.burnSubtitles}
                        disabled={!!saving}
                        onCheckedChange={(burnSubtitles) =>
                          update({ burnSubtitles })
                        }
                      />
                    </SettingsBlock>

                    <div
                      className={cn(
                        "relative space-y-10 pt-10 before:absolute before:top-0 before:left-1/2 before:h-px before:w-1/3 before:-translate-x-1/2 before:bg-border",
                        !current.burnSubtitles &&
                          "pointer-events-none opacity-50"
                      )}
                      inert={!current.burnSubtitles}
                    >
                      <SettingsBlock title="Police">
                        <select
                          id="sub-font"
                          aria-label="Police"
                          className={SELECT_CLASS_NAME}
                          disabled={!!saving}
                          value={current.fontFamily}
                          style={{
                            fontFamily: `"${current.fontFamily}", sans-serif`,
                            fontWeight:
                              WORKER_FONTS.find(
                                (f) => f.id === current.fontFamily
                              )?.weight ?? 400,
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
                        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                          <ValueSlider
                            id="sub-size"
                            label="Taille"
                            min={24}
                            max={120}
                            step={2}
                            value={current.fontSize}
                            disabled={!!saving}
                            hints={["24", "120"]}
                            onValueChange={(fontSize) => update({ fontSize })}
                          />
                          <ValueSlider
                            id="sub-words"
                            label="Mots / ligne"
                            min={2}
                            max={4}
                            step={1}
                            value={current.wordsPerLine}
                            disabled={!!saving}
                            stepLabels={["2", "3", "4"]}
                            onValueChange={(wordsPerLine) =>
                              update({ wordsPerLine })
                            }
                          />
                        </div>
                        <SettingSwitch
                          id="sub-uppercase"
                          label="Majuscules"
                          checked={current.uppercase}
                          disabled={!!saving}
                          onCheckedChange={(uppercase) => update({ uppercase })}
                        />
                      </SettingsBlock>

                      <SettingsBlock title="Placement">
                        <ValueSlider
                          id="sub-vertical"
                          label="Position verticale"
                          min={5}
                          max={95}
                          step={1}
                          value={current.verticalPercent}
                          disabled={!!saving}
                          format={(v) => `${Math.round(v)}%`}
                          hints={["Haut", "Bas"]}
                          onValueChange={(verticalPercent) =>
                            update({ verticalPercent })
                          }
                        />
                      </SettingsBlock>

                      <SettingsBlock title="Couleurs">
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              ["sub-base", "Base", "baseColor"],
                              ["sub-hi", "Surlignage", "highlightColor"],
                              ["sub-outline", "Contour", "outlineColor"],
                            ] as const
                          ).map(([id, label, key]) => (
                            <label
                              key={id}
                              htmlFor={id}
                              className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-2.5"
                            >
                              <input
                                id={id}
                                type="color"
                                className="size-8 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                                disabled={!!saving}
                                value={current[key]}
                                onChange={(e) =>
                                  update({ [key]: e.target.value })
                                }
                              />
                              <span className="min-w-0">
                                <span className="block text-xs font-medium">
                                  {label}
                                </span>
                                <span className="block text-[11px] text-muted-foreground">
                                  {current[key]}
                                </span>
                              </span>
                            </label>
                          ))}
                        </div>
                        <ValueSlider
                          id="sub-outline-size"
                          label="Épaisseur du contour"
                          min={0}
                          max={8}
                          step={1}
                          value={current.outlineSize}
                          disabled={!!saving}
                          hints={["0", "8"]}
                          onValueChange={(outlineSize) =>
                            update({ outlineSize })
                          }
                        />
                      </SettingsBlock>
                    </div>
                  </div>
                </DrawerSection>

                <DrawerSection section={sectionById("output")}>
                  <div className="space-y-10">
                    <SettingsBlock title="Format">
                      {formatItems.length === 0 ? (
                        <EmptyState>Chargement des formats…</EmptyState>
                      ) : (
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {formatItems.map((preset) => {
                            const active = current.outputPresetId === preset.id
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={!!saving}
                                aria-pressed={active}
                                title={`${preset.name} · ${preset.aspectRatio}`}
                                onClick={() => {
                                  update({ outputPresetId: preset.id })
                                  onOutputPresetPreview?.(preset.id)
                                }}
                                className={cn(
                                  "flex flex-col items-center gap-3 rounded-lg border px-3 py-4 text-xs font-medium transition-colors disabled:opacity-50",
                                  active
                                    ? "border-primary bg-primary/10 text-foreground"
                                    : "border-border text-muted-foreground hover:text-foreground"
                                )}
                              >
                                <span className="grid h-8 place-items-center">
                                  <span
                                    className={cn(
                                      "rounded-sm border-2",
                                      FORMAT_SHAPE[formatFamily(preset)],
                                      active
                                        ? "border-primary"
                                        : "border-current"
                                    )}
                                  />
                                </span>
                                <span className="truncate">
                                  {formatLabel(preset)}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </SettingsBlock>

                    <SettingsBlock title="Rendu">
                      <SettingSwitch
                        id="render-master"
                        label="Rendre le master"
                        description="Exporte la vidéo complète montée."
                        checked={current.renderMaster}
                        disabled={!!saving}
                        onCheckedChange={(renderMaster) =>
                          update({ renderMaster })
                        }
                      />
                      {formatItems.some((p) => isBlurFillEligible(p)) ? (
                        <SettingSwitch
                          id="blur-fill"
                          label="Fond flouté"
                          description={
                            blurEligible
                              ? "Remplit les bords avec la vidéo floutée."
                              : "Disponible avec un format paysage."
                          }
                          checked={current.blurFill && blurEligible}
                          disabled={!!saving || !blurEligible}
                          onCheckedChange={(blurFill) => {
                            if (blurEligible) update({ blurFill })
                          }}
                        />
                      ) : null}
                      <div className="relative space-y-4 pt-5 before:absolute before:top-0 before:left-1/2 before:h-px before:w-1/3 before:-translate-x-1/2 before:bg-border">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-medium">
                              Découper le master
                            </p>
                            <p className="text-xs text-muted-foreground">
                              En plusieurs parties ou par durée.
                            </p>
                          </div>
                          <Segmented
                            options={[
                              { value: "off", label: "Non" },
                              { value: "parts", label: "Parties" },
                              { value: "duration", label: "Durée" },
                            ]}
                            value={current.splitMode}
                            disabled={!!saving}
                            onChange={(splitMode) => update({ splitMode })}
                          />
                        </div>
                        {current.splitMode === "parts" ? (
                          <ValueSlider
                            id="split-parts"
                            label="Nombre de parties"
                            min={2}
                            max={20}
                            step={1}
                            value={Math.min(
                              20,
                              Math.max(2, current.splitParts)
                            )}
                            disabled={!!saving}
                            hints={["2", "20"]}
                            onValueChange={(splitParts) =>
                              update({ splitParts })
                            }
                          />
                        ) : null}
                        {current.splitMode === "duration" ? (
                          <ValueSlider
                            id="split-duration"
                            label="Durée max par partie"
                            min={1}
                            max={60}
                            step={1}
                            value={Math.min(
                              60,
                              Math.max(1, current.splitDurationMin)
                            )}
                            disabled={!!saving}
                            format={(v) => `${v} min`}
                            hints={["1 min", "60 min"]}
                            onValueChange={(splitDurationMin) =>
                              update({ splitDurationMin })
                            }
                          />
                        ) : null}
                      </div>
                    </SettingsBlock>
                  </div>
                </DrawerSection>
              </div>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/40 px-6 py-4 md:px-8">
              <p className="text-xs text-muted-foreground">
                {selectedClips} clip{selectedClips > 1 ? "s" : ""} retenu
                {selectedClips > 1 ? "s" : ""}
                {dirty ? (
                  <span className="text-primary">
                    {" "}
                    · modifications non enregistrées
                  </span>
                ) : null}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!!saving}
                  onClick={close}
                  className="rounded-md px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={!dirty || !!saving}
                  onClick={save}
                  className="rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
                >
                  {saving ? "Enregistrement…" : "Enregistrer"}
                </button>
              </div>
            </footer>
          </>
        )}
      </aside>
    </>
  )
}

function DrawerSection({
  section,
  children,
}: {
  section: { label: string; sub: string }
  children: ReactNode
}) {
  return (
    <section className="relative space-y-6 pt-14 before:absolute before:top-0 before:left-1/2 before:h-px before:w-1/3 before:-translate-x-1/2 before:bg-border first:pt-0 first:before:hidden">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-base font-semibold">{section.label}</h3>
        {section.sub ? (
          <span className="truncate text-xs text-muted-foreground">
            {section.sub}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  )
}

function ClipCard({
  clip,
  disabled,
  preview,
  onToggle,
}: {
  clip: Clip
  disabled?: boolean
  preview: ReactNode
  onToggle: (selected: boolean) => void
}) {
  const on = clip.selected
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border transition-all",
        on
          ? "border-primary ring-1 ring-primary"
          : "border-border hover:border-muted-foreground/50"
      )}
    >
      <div className="relative aspect-video bg-muted">
        {preview ?? (
          <span className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">
            Aperçu indisponible
          </span>
        )}
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={on}
        onClick={() => onToggle(!on)}
        className="block w-full space-y-2 p-4 text-left disabled:cursor-default"
      >
        <span className="flex items-start justify-between gap-3">
          <span className="text-sm leading-snug font-medium">
            {clip.title || clip.hook || "Clip"}
          </span>
          <span
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-full border text-xs",
              on
                ? "border-primary bg-primary text-primary-foreground"
                : "border-foreground/40"
            )}
          >
            {on ? <CheckIcon className="size-3.5" /> : null}
          </span>
        </span>
        {clip.hook && clip.title ? (
          <span className="block text-xs text-muted-foreground">
            « {clip.hook} »
          </span>
        ) : null}
        <span className="flex items-center gap-2 pt-1">
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {formatRange(clip.sourceStartMs, clip.sourceEndMs)}
          </span>
          {clip.score != null ? (
            <>
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
                <span
                  className="block h-full bg-primary"
                  style={{ width: `${Math.round(clip.score * 100)}%` }}
                />
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {Math.round(clip.score * 100)}
              </span>
            </>
          ) : null}
        </span>
      </button>
    </div>
  )
}

const FORMAT_SHAPE: Record<FormatFamily, string> = {
  landscape: "aspect-video w-10",
  original: "aspect-video w-10",
  other: "aspect-video w-10",
  portrait: "aspect-[9/16] h-8",
  square: "aspect-square h-7",
  audio: "h-2 w-8",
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
    <div className="size-full">
      <VideoPlayer
        ref={playerRef}
        src={`${src}#t=${start.toFixed(2)},${end.toFixed(2)}`}
        size="md"
        preload="none"
        className="size-full rounded-none"
        editedClock={clipClock}
      />
    </div>
  )
}
