import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { exigirSessao, negarAcesso } from "@/lib/auth/sessao"
import { leadPorEmail, type Db } from "@/lib/email/receber"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Cria um lead a partir da conversa (ou vincula o lead que já tem esse e-mail). Só quando o gestor/consultor pede: remetentes desconhecidos não viram lead sozinhos (evita spam no funil). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = exigirSessao(req)
  if (!auth.ok) return negarAcesso(auth)
  const { id } = await ctx.params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ ok: false, error: "Conversa inválida." }, { status: 400 })

  const db = supabaseAdmin as unknown as Db
  const { data: t } = await db.from("email_threads").select("id, lead_id, contact_email, contact_name, subject").eq("id", id).maybeSingle()
  if (!t) return NextResponse.json({ ok: false, error: "Conversa não encontrada." }, { status: 404 })
  if (t.lead_id) return NextResponse.json({ ok: true, leadId: t.lead_id, criado: false })

  let leadId = await leadPorEmail(db, t.contact_email)
  let criado = false
  if (!leadId) {
    const { data: lead, error } = await db
      .from("leads")
      .insert({
        nome: t.contact_name || t.contact_email, email: t.contact_email, telefone: "", origem: "Outro", status: "novo", temperatura: "morno",
        observacoes: `Lead criado a partir do e-mail "${String(t.subject).slice(0, 200)}".`,
      })
      .select("id").single()
    if (error || !lead) return NextResponse.json({ ok: false, error: "Não foi possível criar o lead." }, { status: 500 })
    leadId = lead.id
    criado = true
  }
  await db.from("email_threads").update({ lead_id: leadId }).eq("id", id)
  return NextResponse.json({ ok: true, leadId, criado })
}
