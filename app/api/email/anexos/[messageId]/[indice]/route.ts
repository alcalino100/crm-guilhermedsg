import { NextResponse } from "next/server"
import { z } from "zod"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { exigirSessao, negarAcesso } from "@/lib/auth/sessao"
import type { Db } from "@/lib/email/receber"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Baixa um anexo recebido: confere a sessão e redireciona para uma URL assinada de 60 s (o bucket é privado). */
export async function GET(req: Request, ctx: { params: Promise<{ messageId: string; indice: string }> }) {
  const auth = exigirSessao(req)
  if (!auth.ok) return negarAcesso(auth)
  const { messageId, indice } = await ctx.params
  const i = Number(indice)
  if (!z.string().uuid().safeParse(messageId).success || !Number.isInteger(i) || i < 0) return NextResponse.json({ ok: false, error: "Anexo inválido." }, { status: 400 })

  const db = supabaseAdmin as unknown as Db
  const { data } = await db.from("email_messages").select("attachments").eq("id", messageId).maybeSingle()
  const anexo = (data?.attachments as { path?: string; filename?: string }[] | undefined)?.[i]
  if (!anexo?.path) return NextResponse.json({ ok: false, error: "Anexo não encontrado." }, { status: 404 })

  const { data: url, error } = await db.storage!.from("email-anexos").createSignedUrl(anexo.path, 60, { download: anexo.filename || true })
  if (error || !url?.signedUrl) return NextResponse.json({ ok: false, error: "Não foi possível gerar o link." }, { status: 500 })
  return NextResponse.redirect(url.signedUrl, 302)
}
