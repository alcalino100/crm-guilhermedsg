import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { exigirSessao, negarAcesso } from "@/lib/auth/sessao"
import { configEmail, getResend } from "@/lib/email/resend"
import { enviarEmail } from "@/lib/email/enviar"
import type { Db } from "@/lib/email/receber"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const Corpo = z.object({
  threadId: z.string().uuid().optional(),
  leadId: z.string().uuid().nullish(),
  para: z.string().max(254).optional(),
  cc: z.array(z.string().max(254)).max(10).optional(),
  assunto: z.string().max(500).optional(),
  texto: z.string().min(1).max(20000),
})

/** Envia um e-mail (nova conversa ou resposta). Exige sessão do CRM, mesma origem e perfil que não seja somente leitura. */
export async function POST(req: Request) {
  const auth = exigirSessao(req)
  if (!auth.ok) return negarAcesso(auth)

  const v = Corpo.safeParse(await req.json().catch(() => null))
  if (!v.success) return NextResponse.json({ ok: false, error: "Dados inválidos." }, { status: 400 })

  const db = supabaseAdmin as unknown as Db
  const { data: u } = await db.from("usuarios").select("id, nome, status").eq("id", auth.sessao.id).maybeSingle()
  if (!u || u.status !== "ativo") return NextResponse.json({ ok: false, error: "Usuário inativo." }, { status: 401 })

  let resend
  try { resend = getResend() } catch (e) { return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Resend não configurada." }, { status: 503 }) }

  const r = await enviarEmail(db, resend as never, configEmail(), { ...v.data, leadId: v.data.leadId ?? null, autor: { id: u.id, nome: u.nome } })
  if (!r.ok) return NextResponse.json({ ok: false, error: r.erro }, { status: r.status })
  return NextResponse.json({ ok: true, threadId: r.threadId, mensagemId: r.mensagemId })
}
