import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { exigirSessao, negarAcesso } from "@/lib/auth/sessao"
import type { Db } from "@/lib/email/receber"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const Corpo = z.object({
  lido: z.literal(true).optional(),
  status: z.enum(["open", "closed", "archived"]).optional(),
  leadId: z.string().uuid().nullable().optional(),
})

/** Marca como lida, muda o status (aberta/fechada/arquivada) ou vincula/desvincula um lead. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = exigirSessao(req)
  if (!auth.ok) return negarAcesso(auth)
  const { id } = await ctx.params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ ok: false, error: "Conversa inválida." }, { status: 400 })
  const v = Corpo.safeParse(await req.json().catch(() => null))
  if (!v.success) return NextResponse.json({ ok: false, error: "Dados inválidos." }, { status: 400 })

  const patch: Record<string, unknown> = {}
  if (v.data.lido) patch.unread_count = 0
  if (v.data.status) patch.status = v.data.status
  if (v.data.leadId !== undefined) patch.lead_id = v.data.leadId
  if (!Object.keys(patch).length) return NextResponse.json({ ok: false, error: "Nada para alterar." }, { status: 400 })

  const db = supabaseAdmin as unknown as Db
  const { data, error } = await db.from("email_threads").update(patch).eq("id", id).select("id").maybeSingle()
  if (error) return NextResponse.json({ ok: false, error: "Não foi possível atualizar." }, { status: 500 })
  if (!data) return NextResponse.json({ ok: false, error: "Conversa não encontrada." }, { status: 404 })
  return NextResponse.json({ ok: true })
}
