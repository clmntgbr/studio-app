"use client"

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  DEFAULT_MANUAL_THRESHOLD_DB,
  SilenceSettingsPanel,
  type SilenceDraft,
} from "@/components/media/silence-settings-panel"
import type { MediaConfiguration } from "@/lib/media/types"
import { useEffect, useMemo, useState } from "react"

type Draft = SilenceDraft

function draftFrom(cfg: MediaConfiguration): Draft {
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
  }
}

export type SilenceApplyPayload = {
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
  }
}

export function SilenceDrawer({
  open,
  onOpenChange,
  config,
  saving,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: MediaConfiguration | null | undefined
  saving?: boolean
  onSave: (payload: SilenceApplyPayload) => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)

  useEffect(() => {
    if (!open || !config) return
    setDraft(draftFrom(config))
  }, [open, config])

  const current = draft ?? (config ? draftFrom(config) : null)

  const dirty = useMemo(() => {
    if (!config || !current) return false
    const base = draftFrom(config)
    return JSON.stringify(base) !== JSON.stringify(current)
  }, [config, current])

  function update(next: Partial<Draft>) {
    if (saving || !current) return
    setDraft({ ...current, ...next })
  }

  function save() {
    if (!config || !current || !dirty || saving) return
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
      },
    })
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next && saving) return
        onOpenChange(next)
      }}
      direction="right"
      handleOnly
    >
      <DrawerContent className="clip-factory">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-[#232733] px-5 py-4">
            <DrawerTitle>Silence / Cut settings</DrawerTitle>
            <DrawerDescription className="mt-1">
              Save regenerates silence &amp; text analysis, rebuilds the timeline,
              then reloads the editor.
            </DrawerDescription>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            {!current ? (
              <p className="text-[11px] text-[#8b93a7]">
                Loading silence settings…
              </p>
            ) : (
              <SilenceSettingsPanel
                value={current}
                disabled={!!saving}
                onChange={update}
              />
            )}
          </div>

          <div className="flex shrink-0 gap-2 border-t border-[#232733] px-5 py-4">
            <button
              type="button"
              className="cf-btn flex-1"
              disabled={!!saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="cf-btn cf-btn-primary flex-1"
              disabled={!dirty || !!saving || !current}
              onClick={save}
            >
              {saving ? "Rebuilding…" : "Save & rebuild"}
            </button>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  )
}
