export type TranscriptWord = {
  wordIndex: number
  text: string
  sourceStartMs: number
  sourceEndMs: number
  confidence?: number | null
  speaker?: string | null
}

export type Transcript = {
  id: string
  mediaFileId: string
  language?: string | null
  text?: string | null
  provider: string
  status: string
  createdAt: string
  words: TranscriptWord[]
}
