import { proxyBackend } from "@/lib/proxy-backend"

export async function GET(request: Request) {
  return proxyBackend(request, "/subtitle-styles")
}

export async function POST(request: Request) {
  return proxyBackend(request, "/subtitle-styles")
}
