// Etapas do funil que viram evento na Meta (Conversions API). O CRM é a única fonte desses eventos.
import { enviarEventoCapi, type MetaEventName } from "@/lib/meta/capi"

export type Db = { from: (t: string) => any }

export const EVENTO_POR_ETAPA: Record<string, MetaEventName> = {
  "visita agendada": "ReuniaoAgendada", // "Reunião Agendada" no pipeline
  negociando: "Proposta", // "Proposta / Negociando"
}

export function eventoDaEtapa(status: string): MetaEventName | null {
  return EVENTO_POR_ETAPA[String(status ?? "").trim().toLowerCase()] ?? null
}

/** Telefone só com dígitos e DDI 55 (10/11 dígitos => acrescenta 55). */
export function telefoneComDdi(bruto: string): string {
  const d = String(bruto ?? "").replace(/\D/g, "")
  return d.length === 10 || d.length === 11 ? `55${d}` : d
}

export type ResultadoEtapa = { ok: boolean; duplicado?: boolean; motivo?: string; evento?: MetaEventName }

/**
 * Envia o evento da etapa (uma vez por lead e evento: remarcar a reunião não duplica).
 * Lê os dados do lead no banco, nunca do navegador, exceto o valor da proposta, que pode vir já digitado na tela.
 */
export async function enviarEventoDeEtapa(db: Db, leadId: string, status: string, opts: { valor?: number | null } = {}): Promise<ResultadoEtapa> {
  const evento = eventoDaEtapa(status)
  if (!evento) return { ok: false, motivo: "etapa_sem_evento" }

  const { data: lead } = await db.from("leads").select(
    "id, nome, telefone, email, corretor_id, meta_campaign_id, meta_adset_id, meta_ad_id, utm_campaign, utm_adset, utm_ad, fbc, fbp, client_ip, client_ua, valor_proposta",
  ).eq("id", leadId).maybeSingle()
  if (!lead) return { ok: false, motivo: "lead_nao_encontrado", evento }
  if (!String(lead.telefone ?? "").replace(/\D/g, "")) return { ok: false, motivo: "sem_telefone", evento }

  const { data: jaEnviado } = await db.from("meta_event_logs").select("id").eq("lead_id", leadId).eq("event_name", evento).eq("status", "enviado").limit(1)
  if (jaEnviado && jaEnviado.length > 0) return { ok: true, duplicado: true, evento }

  const valor = evento === "Proposta" ? (opts.valor ?? lead.valor_proposta ?? null) : null
  const r = await enviarEventoCapi(evento, {
    lead_id: lead.id, telefone: telefoneComDdi(lead.telefone), nome: lead.nome, email: lead.email || null, valor,
    corretor_id: lead.corretor_id, campanha_id: lead.meta_campaign_id, adset_id: lead.meta_adset_id, ad_id: lead.meta_ad_id,
    utm_campaign: lead.utm_campaign, utm_adset: lead.utm_adset, utm_ad: lead.utm_ad,
    fbc: lead.fbc, fbp: lead.fbp, ip: lead.client_ip, ua: lead.client_ua,
  }, "etapa")
  return { ok: r.ok, motivo: r.ok ? undefined : r.erro ?? "falha_envio", evento }
}
