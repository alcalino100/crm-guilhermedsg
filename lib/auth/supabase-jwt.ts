import crypto from "crypto"

/**
 * Ponte de login: o CRM tem login próprio (tabela `usuarios` + cookie assinado), não o Supabase Auth.
 * Para o RLS do banco reconhecer o usuário do CRM no navegador (consultas e realtime), o servidor emite um JWT
 * assinado com o JWT Secret do projeto Supabase. As políticas confiam na claim de topo `crm_uid`
 * (ver public.is_crm_user() no banco); como só o servidor conhece o segredo, o navegador não consegue forjá-la.
 *
 * Segredo: SUPABASE_JWT_SECRET (Supabase > Project Settings > API > JWT Secret). Nunca vai para o navegador.
 * Sem o segredo, nenhum token é emitido: o navegador fica só com a chave pública, que o RLS bloqueia.
 */
export const TTL_JWT_SUPABASE_SEG = 3600

const b64 = (v: string) => Buffer.from(v).toString("base64url")

export type JwtSupabase = { token: string; exp: number }

export function emitirJwtSupabase(
  u: { id: string; role: string },
  agoraMs = Date.now(),
  ttlSeg = TTL_JWT_SUPABASE_SEG,
): JwtSupabase | null {
  const segredo = process.env.SUPABASE_JWT_SECRET
  if (!segredo) return null
  const iat = Math.floor(agoraMs / 1000)
  const exp = iat + ttlSeg
  const cabecalho = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  const corpo = b64(
    JSON.stringify({
      aud: "authenticated",
      role: "authenticated",
      sub: u.id,
      crm_uid: u.id,
      crm_role: u.role,
      iss: "crm-guilhermedsg",
      iat,
      exp,
    }),
  )
  const assinatura = crypto.createHmac("sha256", segredo).update(`${cabecalho}.${corpo}`).digest("base64url")
  return { token: `${cabecalho}.${corpo}.${assinatura}`, exp }
}
