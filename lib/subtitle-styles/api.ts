import { parseApiError } from "@/lib/api-error"
import type { SubtitleStyle, SubtitleStylePatch } from "./types"

function normalizeStyle(raw: SubtitleStyle & { settings?: unknown }): SubtitleStyle {
  const settings =
    raw.settings && typeof raw.settings === "object" && !Array.isArray(raw.settings)
      ? (raw.settings as SubtitleStyle["settings"])
      : {}
  return { ...raw, settings }
}

export async function listSubtitleStyles(): Promise<SubtitleStyle[]> {
  const response = await fetch("/api/subtitle-styles", { method: "GET" })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to list subtitle styles")
  }
  const data = await response.json()
  const list = Array.isArray(data) ? data : []
  return list.map((s) => normalizeStyle(s))
}

export async function getSubtitleStyle(id: string): Promise<SubtitleStyle> {
  const response = await fetch(`/api/subtitle-styles/${id}`, { method: "GET" })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to get subtitle style")
  }
  return normalizeStyle(await response.json())
}

export async function createSubtitleStyle(
  input: SubtitleStylePatch & { name: string }
): Promise<SubtitleStyle> {
  const response = await fetch("/api/subtitle-styles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to create subtitle style")
  }
  return normalizeStyle(await response.json())
}

export async function updateSubtitleStyle(
  id: string,
  patch: SubtitleStylePatch
): Promise<SubtitleStyle> {
  const response = await fetch(`/api/subtitle-styles/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    throw await parseApiError(response, "Failed to update subtitle style")
  }
  return normalizeStyle(await response.json())
}
