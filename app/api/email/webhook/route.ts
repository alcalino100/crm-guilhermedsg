import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { getResend } from "@/lib/email/resend"
import { atualizarStatusEnvio, processarEmailRecebido, type Db } from "@/lib/email/receber"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Webhook da Resend (assinatura Svix). Eventos tratados:
 *  - email.received  → grava o e-mail recebido na conversa certa (idempotente);
 *  - email.delivered / bounced / complained / failed → atualiza o status do e-mail enviado.
 * Sem assinatura válida: 401. Falha ao processar: 500 (a Resend tenta de novo; a gravação é idempotente).
 */
export async function POST(req: Request) {
  const segredo = process.env.RESEND_WEBHOOK_SECRET
  if (!segredo) return NextResponse.json({ ok: false, error: "RESEND_WEBHOOK_SECRET não configurado." }, { status: 503 })

  const payload = await req.text()
  let evento
  try {
    evento = getResend().webhooks.verify({
      payload,
      headers: { id: req.headers.get("svix-id") ?? "", timestamp: req.headers.get("svix-timestamp") ?? "", signature: req.headers.get("svix-signature") ?? "" },
      webhookSecret: segredo,
    })
  } catch {
    return NextResponse.json({ ok: false, error: "Assinatura inválida." }, { status: 401 })
  }

  const db = supabaseAdmin as unknown as Db
  try {
    if (evento.type === "email.received") {
      const r = await processarEmailRecebido(db, getResend() as never, evento.data.email_id)
      return NextResponse.json({ ok: true, duplicado: r.duplicado })
    }
    if (evento.type === "email.delivered" || evento.type === "email.bounced" || evento.type === "email.complained" || evento.type === "email.failed") {
      const d = evento.data as unknown as { email_id: string; failed?: { reason?: string }; bounce?: { message?: string } }
      await atualizarStatusEnvio(db, evento.type, d.email_id, d.failed?.reason ?? d.bounce?.message)
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json({ ok: true, ignorado: evento.type })
  } catch (e) {
    console.error("email/webhook:", e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: false, error: "Falha ao processar o evento." }, { status: 500 })
  }
}
