import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { exigirSessao, negarAcesso } from "@/lib/auth/sessao"
import { emitirJwtSupabase } from "@/lib/auth/supabase-jwt"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Entrega ao navegador um JWT curto (1h) para o RLS do Supabase reconhecer o usuário do CRM.
 * Exige a sessão do servidor (cookie HttpOnly) e confere no banco se o usuário continua ativo,
 * lendo o perfil atual do banco (não o do cookie).
 */
export async function GET(req: Request) {
  const auth = exigirSessao(req)
  if (!auth.ok) return negarAcesso(auth)

  const { data, error } = await supabaseAdmin
    .from("usuarios")
    .select("id, role, status")
    .eq("id", auth.sessao.id)
    .maybeSingle()
  if (error || !data || data.status !== "ativo") {
    return NextResponse.json({ ok: false, error: "Usuário inativo ou não encontrado." }, { status: 401 })
  }

  const jwt = emitirJwtSupabase({ id: data.id, role: data.role })
  if (!jwt) {
    return NextResponse.json({ ok: false, error: "SUPABASE_JWT_SECRET não configurado no servidor." }, { status: 503 })
  }
  return NextResponse.json({ ok: true, token: jwt.token, exp: jwt.exp }, { headers: { "Cache-Control": "no-store" } })
}
