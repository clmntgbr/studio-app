import { proxyBackend } from "@/lib/proxy-backend"
import { NextRequest } from "next/server"

type Ctx = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params
  const qs = request.nextUrl.search
  return proxyBackend(request, `/media/${id}/transcript${qs}`)
}
