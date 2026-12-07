import { NextResponse } from "next/server"
import { supabaseAdmin } from "@/lib/supabase/admin"
import { capturaSchema, capturarLead, origensPermitidas, telefoneBR, type Db } from "@/lib/leads/captura"
import { enviarEventoCapi, enviarLeadCapi } from "@/lib/meta/capi"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MAX_BYTES = 20_000
const JANELA_MS = 10 * 60_000
const MAX_POR_JANELA = 6
const tentativas = new Map<string, number[]>() // melhor esforço por instância; o firewall da Vercel é a barreira principal

const cabecalhosCors = (origem: string) => ({
  "Access-Control-Allow-Origin": origem,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
})
const json = (corpo: Record<string, unknown>, status: number, origem?: string) =>
  NextResponse.json(corpo, { status, headers: origem ? cabecalhosCors(origem) : { Vary: "Origin" } })

function limiteExcedido(ip: string, agora = Date.now()): boolean {
  const recentes = (tentativas.get(ip) ?? []).filter((t) => agora - t < JANELA_MS)
  recentes.push(agora)
  tentativas.set(ip, recentes)
  if (tentativas.size > 5000) for (const [k, v] of tentativas) if (!v.some((t) => agora - t < JANELA_MS)) tentativas.delete(k)
  return recentes.length > MAX_POR_JANELA
}

export async function OPTIONS(req: Request) {
  const origem = req.headers.get("origin") ?? ""
  if (!origensPermitidas().includes(origem)) return new NextResponse(null, { status: 403 })
  return new NextResponse(null, { status: 204, headers: cabecalhosCors(origem) })
}

/**
 * Recebe o formulário de contato do site (origem permitida por LEAD_ALLOWED_ORIGINS), cria o lead no CRM e avisa a Meta (CAPI).
 * Sem login por natureza: protegido por origem, validação, isca anti-robô, tempo mínimo, limite por IP e consentimento obrigatório.
 */
export async function POST(req: Request) {
  const origem = req.headers.get("origin") ?? ""
  if (!origensPermitidas().includes(origem)) return json({ ok: false, erro: "Origem não permitida." }, 403)

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "desconhecido"
  if (limiteExcedido(ip)) return json({ ok: false, erro: "Muitas tentativas. Tente de novo em alguns minutos." }, 429, origem)

  const bruto = await req.text()
  if (bruto.length > MAX_BYTES) return json({ ok: false, erro: "Requisição grande demais." }, 413, origem)
  let corpo: unknown
  try { corpo = JSON.parse(bruto) } catch { return json({ ok: false, erro: "Dados inválidos." }, 400, origem) }

  const v = capturaSchema.safeParse(corpo)
  if (!v.success) return json({ ok: false, erro: v.error.issues[0]?.message ?? "Dados inválidos." }, 400, origem)
  const d = v.data

  // Robôs: isca preenchida ou envio rápido demais. Responde "ok" para não dar pista, sem gravar nada.
  if (d.hp || (d.t !== undefined && d.t < 1200)) return json({ ok: true }, 200, origem)

  const r = await capturarLead(supabaseAdmin as unknown as Db, d, { ip, ua: req.headers.get("user-agent") })
  if (!r.ok) return json({ ok: false, erro: r.erro }, r.status, origem)

  // Conversions API (best-effort, no máximo 2,5 s): mesmo event_id do Pixel do navegador => a Meta deduplica.
  if (r.novo) {
    const tel = telefoneBR(d.telefone)
    if (tel) {
      await Promise.race([
        enviarLeadCapi({
          lead_id: r.leadId, telefone: tel, nome: d.nome, email: d.email || null, fbc: d.fbc || null, fbp: d.fbp || null,
          ip: ip === "desconhecido" ? null : ip, ua: req.headers.get("user-agent"), event_id: d.event_id || null, event_source_url: d.pagina || null,
          utm_campaign: d.utm_campaign || null, utm_adset: d.utm_term || null, utm_ad: d.utm_content || null,
        }).catch(() => null),
        new Promise((res) => setTimeout(res, 2500)),
      ])
      // Lead que passou no filtro do formulário => evento LeadQualificado (mesmo event_id do pixel + "_q" para deduplicar).
      if (d.tags?.includes("qualificado")) {
        await Promise.race([
          enviarEventoCapi("LeadQualificado", {
            lead_id: r.leadId, telefone: tel, nome: d.nome, email: d.email || null, fbc: d.fbc || null, fbp: d.fbp || null,
            ip: ip === "desconhecido" ? null : ip, ua: req.headers.get("user-agent"), event_source_url: d.pagina || null,
            event_id: d.event_id ? `${d.event_id}_q` : null,
            utm_campaign: d.utm_campaign || null, utm_adset: d.utm_term || null, utm_ad: d.utm_content || null,
          }, "lead_event").catch(() => null),
          new Promise((res) => setTimeout(res, 2500)),
        ])
      }
    }
  }
  return json({ ok: true }, 200, origem)
}
