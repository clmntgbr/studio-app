import { parseApiError } from "@/lib/api-error"
import type { Transcript } from "./types"

export async function getMediaTranscript(mediaId: string): Promise<Transcript> {
  const response = await fetch(`/api/media/${mediaId}/transcript`, {
    method: "GET",
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to load transcript")
  }
  return response.json()
}
