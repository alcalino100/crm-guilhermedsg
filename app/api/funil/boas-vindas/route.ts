import { NextResponse } from "next/server"
import { processarBoasVindas } from "@/lib/funil/boas-vindas"
import { logger } from "@/lib/logger"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

// Cron (a cada minuto): envia o modelo de boas-vindas aos leads qualificados do funil que não chamaram no WhatsApp.
// Protegido por CRON_SECRET (Vercel envia "Authorization: Bearer $CRON_SECRET").
async function tratar(req: Request) {
  const secret = process.env.CRON_SECRET
  const autorizado = !!secret && req.headers.get("authorization") === `Bearer ${secret}`
  if (!autorizado) return NextResponse.json({ ok: false, erro: "não autorizado" }, { status: 401 })
  try {
    const r = await processarBoasVindas()
    if (r.enviados || r.erros) logger.info("[funil-bv] ciclo", { ...r })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    logger.error("[funil-bv] falha no ciclo", { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ ok: false, erro: "falha no processamento" }, { status: 500 })
  }
}

export const GET = tratar
export const POST = tratar
