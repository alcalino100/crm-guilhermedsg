// Envia à Meta (CAPI) o evento da etapa em que o lead entrou: Reunião Agendada => ReuniaoAgendada, Proposta => Proposta.
// Os dados do lead vêm do banco; do navegador só entram o id, a etapa e (opcional) o valor da proposta.
import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { enviarEventoDeEtapa, eventoDaEtapa, type Db } from "@/lib/meta/etapas"
import { exigirSessao, negarAcesso } from "@/lib/auth/sessao"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 30

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: Request) {
  const auth = exigirSessao(req)
  if (!auth.ok) return negarAcesso(auth)

  let body: any
  try { body = await req.json() } catch { return NextResponse.json({ ok: false, erro: "body JSON inválido" }, { status: 400 }) }
  const leadId = String(body?.lead_id ?? "")
  const etapa = String(body?.etapa ?? "")
  if (!UUID.test(leadId) || !eventoDaEtapa(etapa)) return NextResponse.json({ ok: false, erro: "lead_id ou etapa inválidos" }, { status: 400 })
  const valorNum = Number(body?.valor)
  const valor = Number.isFinite(valorNum) && valorNum > 0 ? valorNum : null

  const r = await enviarEventoDeEtapa(supabaseAdmin as unknown as Db, leadId, etapa, { valor })
  return NextResponse.json(r, { status: r.ok || r.motivo === "etapa_sem_evento" ? 200 : r.motivo === "lead_nao_encontrado" ? 404 : 502 })
}
