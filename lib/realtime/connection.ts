export type RealtimeConnection = {
  token: string
  channel: string
  wsUrl: string
}

let connectionRequest: Promise<RealtimeConnection | null> | null = null

let pendingMediaId: string | null = null

export function getRealtimeConnection(
  force = false,
  mediaId?: string,
): Promise<RealtimeConnection | null> {
  if (force || (mediaId ?? null) !== pendingMediaId) {
    connectionRequest = null
    pendingMediaId = mediaId ?? null
  }
  if (!connectionRequest) {
    connectionRequest = fetchRealtimeConnection(mediaId).then((connection) => {
      if (!connection) connectionRequest = null
      return connection
    })
  }
  return connectionRequest
}

export function clearRealtimeConnection() {
  connectionRequest = null
  pendingMediaId = null
}

async function fetchRealtimeConnection(
  mediaId?: string,
): Promise<RealtimeConnection | null> {
  try {
    const url = new URL("/api/realtime/connection", window.location.origin)
    if (mediaId) {
      url.searchParams.set("mediaId", mediaId)
    }
    const response = await fetch(url.pathname + url.search, {
      method: "GET",
      cache: "no-store",
    })
    if (!response.ok) return null

    const data = (await response.json()) as Partial<RealtimeConnection>
    if (!data.token || !data.channel || !data.wsUrl) return null

    return {
      token: data.token,
      channel: data.channel,
      wsUrl: data.wsUrl,
    }
  } catch {
    return null
  }
}
