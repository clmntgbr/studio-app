import { parseApiError } from "@/lib/api-error"
import type { OutputPreset, RenderBatch, RenderJob } from "./types"

export async function listOutputPresets(): Promise<OutputPreset[]> {
  const response = await fetch("/api/output-presets", { method: "GET" })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to list output presets")
  }
  return response.json()
}

export async function createMediaRender(
  mediaId: string,
  input: {
    presetId: string
    kind?: string
    burnSubtitles?: boolean
    subtitleStyleId?: string
    force?: boolean
  }
): Promise<RenderJob> {
  const response = await fetch(`/api/media/${mediaId}/renders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      presetId: input.presetId,
      kind: input.kind ?? "master",
      burnSubtitles: input.burnSubtitles ?? false,
      force: input.force ?? true,
      ...(input.subtitleStyleId
        ? { subtitleStyleId: input.subtitleStyleId }
        : {}),
    }),
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to create render")
  }
  return response.json()
}

/** One click = one batch (master ± split parts + selected clips). */
export async function createMediaRenderBatch(
  mediaId: string,
  input: {
    presetId: string
    includeMaster: boolean
    clipIds: string[]
    clipPresetId?: string
    burnSubtitles?: boolean
    subtitleStyleId?: string
    force?: boolean
  }
): Promise<RenderBatch> {
  const response = await fetch(`/api/media/${mediaId}/renders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      presetId: input.presetId,
      includeMaster: input.includeMaster,
      clipIds: input.clipIds,
      burnSubtitles: input.burnSubtitles ?? false,
      force: input.force ?? true,
      ...(input.clipPresetId ? { clipPresetId: input.clipPresetId } : {}),
      ...(input.subtitleStyleId
        ? { subtitleStyleId: input.subtitleStyleId }
        : {}),
    }),
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to create render batch")
  }
  return response.json()
}

/** Render one LLM/manual clip as its own vertical (or chosen preset) encode. */
export async function createClipRender(
  clipId: string,
  input?: {
    presetId?: string
    subtitleStyleId?: string
    burnSubtitles?: boolean
    force?: boolean
  }
): Promise<RenderJob> {
  const response = await fetch(`/api/clips/${clipId}/render`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(input?.presetId ? { presetId: input.presetId } : {}),
      ...(input?.subtitleStyleId
        ? { subtitleStyleId: input.subtitleStyleId }
        : {}),
      burnSubtitles: input?.burnSubtitles ?? false,
      force: input?.force ?? true,
    }),
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to create clip render")
  }
  return response.json()
}

export async function listMediaRenders(mediaId: string): Promise<RenderBatch[]> {
  const response = await fetch(`/api/media/${mediaId}/renders`, {
    method: "GET",
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to list renders")
  }
  const data = await response.json()
  if (!Array.isArray(data)) return []
  // Batches have `outputs`; legacy encode rows fall back as single-output batches.
  return data.map((row: RenderBatch | RenderJob) => {
    if ("outputs" in row && Array.isArray(row.outputs)) {
      return row as RenderBatch
    }
    const job = row as RenderJob
    return {
      id: job.batchId || job.id,
      mediaFileId: job.mediaFileId,
      status: job.status,
      progress: job.progress,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
      outputs: [job],
    }
  })
}

/** Same-origin API proxy URL (batch id preferred; legacy encode id still works). */
export function renderDownloadURL(batchOrRenderId: string, part?: number): string {
  const q = part && part > 0 ? `?part=${part}` : ""
  return `/api/renders/${batchOrRenderId}/download${q}`
}

/** Download a batch: 1 mp4 or zip of all completed keys (master + split parts + clips). */
export async function downloadRender(
  batchOrRenderId: string,
  part?: number
): Promise<void> {
  const response = await fetch(renderDownloadURL(batchOrRenderId, part), {
    method: "GET",
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to download render")
  }
  const blob = await response.blob()
  const cd = response.headers.get("content-disposition") ?? ""
  const match = /filename="?([^";]+)"?/i.exec(cd)
  const filename =
    match?.[1] ??
    (part && part > 0
      ? `render-${batchOrRenderId}-part-${String(part).padStart(2, "0")}.mp4`
      : `render-${batchOrRenderId}.mp4`)
  const objectURL = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = objectURL
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(objectURL)
}
