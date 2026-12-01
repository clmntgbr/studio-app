export type OutputPreset = {
  id: string
  name: string
  width: number
  height: number
  aspectRatio: string
  cropMode: string
  videoCodec: string
  audioCodec: string
  fps?: number | null
  loudnessLufs?: number | null
  settings: unknown
}

export type RenderJob = {
  id: string
  batchId?: string
  mediaFileId: string
  timelineId: string
  kind: string
  strategy: string
  outputPresetId: string
  clipId?: string | null
  status: string
  progress: number
  errorMessage?: string | null
  storageKey?: string | null
  /** Extra MinIO keys when masterSplit produced part-01… files. */
  outputParts?: string[]
  durationMs?: number | null
  sizeBytes?: number | null
  createdAt: string
  completedAt?: string | null
}

/** One Render click: 0–1 master (optionally split into N parts) + N clips. */
export type RenderBatch = {
  id: string
  mediaFileId: string
  status: string
  progress: number
  errorMessage?: string | null
  createdAt: string
  startedAt?: string | null
  completedAt?: string | null
  outputs: RenderJob[]
}
