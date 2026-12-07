import { wsupabase } from "@/lib/whatsapp/server"
import { logger } from "@/lib/logger"
import { dentroDoHorario, type AgentRules } from "@/lib/ai/rules"
import { enviarModeloOficial } from "@/lib/whatsapp-oficial/client"
import { instanceDoCanal } from "@/lib/whatsapp-oficial/config"
import { registrarEnvioOficial } from "@/lib/whatsapp-oficial/envio"
import { renderizarModelo } from "@/lib/whatsapp-oficial/modelo"
import { telefoneComDdi } from "@/lib/meta/etapas"

/**
 * Boas-vindas proativas no WhatsApp para leads qualificados vindos do funil (landing).
 * Regra: se o lead não chamou sozinho em N minutos, o CRM manda um modelo APROVADO (único tipo permitido
 * fora da janela de 24h). Quando ele responde, a IA assume a conversa (já recebe as respostas do funil).
 * Estado do lead fica em tags `bv:*` (sem tabela nova). Desligado por padrão: FUNIL_BV_ATIVO=true liga.
 */

const db = wsupabase as unknown as { from: (t: string) => any }

export const TAG_FUNIL = "funil-ga"
export const TAG_QUALIFICADO = "qualificado"
export const TAG_ENVIANDO = "bv:enviando"
export const TAG_ENVIADO = "bv:enviado"
export const TAG_PULOU = "bv:pulou"
export const TAG_ERRO = "bv:erro"

export type ConfigBoasVindas = {
  ativo: boolean
  modelo: string
  idioma: string
  atrasoMin: number
  idadeMaxHoras: number
  timezone: string
  inicio: string
  fim: string
  dias: number[]
  texto: string
}

export function configBoasVindas(env: NodeJS.ProcessEnv = process.env): ConfigBoasVindas {
  const num = (v: string | undefined, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d)
  return {
    ativo: env.FUNIL_BV_ATIVO === "true",
    modelo: env.FUNIL_BV_MODELO || "boas_vindas_funil_ga",
    idioma: env.FUNIL_BV_IDIOMA || "pt_BR",
    atrasoMin: num(env.FUNIL_BV_ATRASO_MIN, 3),
    idadeMaxHoras: num(env.FUNIL_BV_IDADE_MAX_H, 20),
    timezone: env.FUNIL_BV_TIMEZONE || "America/Sao_Paulo",
    inicio: env.FUNIL_BV_INICIO || "08:30",
    fim: env.FUNIL_BV_FIM || "19:30",
    dias: (env.FUNIL_BV_DIAS || "1,2,3,4,5,6").split(",").map((x) => Number(x.trim())).filter((n) => n >= 0 && n <= 6),
    // Só usado para registrar no Inbox o que o lead recebeu; precisa refletir o corpo do modelo aprovado.
    texto: env.FUNIL_BV_TEXTO || "Oi {{1}}! Aqui é da GA · Gestão de Tráfego. Vi que você preencheu o formulário sobre a {{2}}. Posso te fazer duas perguntas rápidas para entender o momento da empresa?",
  }
}

export function horarioComercial(cfg: ConfigBoasVindas, agora = new Date()): boolean {
  const rules = { schedule: { enabled: true, timezone: cfg.timezone, start: cfg.inicio, end: cfg.fim, days: cfg.dias } } as unknown as AgentRules
  return dentroDoHorario(rules, agora)
}

export const primeiroNome = (nome: string | null | undefined) => (String(nome ?? "").trim().split(/\s+/)[0] || "tudo bem").slice(0, 40)

/** Empresa vem de "Empresa: X | Segmento: ..." nas observações gravadas pela landing. */
export function empresaDasObservacoes(obs: string | null | undefined): string {
  const m = /Empresa:\s*([^|]+)/i.exec(String(obs ?? ""))
  const v = (m?.[1] ?? "").trim()
  return (v || "sua empresa").slice(0, 60)
}

export const temEstado = (tags: string[] | null | undefined) => (tags ?? []).some((t) => t.startsWith("bv:"))

export type LeadFunil = { id: string; nome: string | null; telefone: string | null; tags: string[] | null; observacoes: string | null; criado_em: string; atualizado_em: string | null }
export type ResultadoBoasVindas = { analisados: number; enviados: number; pulados: number; erros: number; fora_do_horario?: boolean; desligado?: boolean }

async function marcar(leadId: string, tags: string[], adicionar: string[], remover: string[] = []) {
  const novas = Array.from(new Set([...tags.filter((t) => !remover.includes(t)), ...adicionar]))
  await db.from("leads").update({ tags: novas, atualizado_em: new Date().toISOString() }).eq("id", leadId)
  return novas
}

async function canalAtivo(): Promise<string | null> {
  const { data } = await db.from("whatsapp_oficial_canais").select("phone_number_id, ativo, modo").eq("ativo", true).limit(10)
  const lista = (data ?? []) as Array<{ phone_number_id: string; modo?: string }>
  const escolhido = lista.find((c) => c.modo === "ia") ?? lista[0]
  return escolhido ? instanceDoCanal(escolhido.phone_number_id) : null
}

async function jaFalouComigo(telefone: string, leadId: string): Promise<boolean> {
  const { data } = await db.from("whatsapp_mensagens").select("id").or(`telefone.eq.${telefone},lead_id.eq.${leadId}`).limit(1)
  return (data ?? []).length > 0
}

export async function processarBoasVindas(agora = new Date(), cfg = configBoasVindas()): Promise<ResultadoBoasVindas> {
  const r: ResultadoBoasVindas = { analisados: 0, enviados: 0, pulados: 0, erros: 0 }
  if (!cfg.ativo) return { ...r, desligado: true }
  if (!horarioComercial(cfg, agora)) return { ...r, fora_do_horario: true }

  const ate = new Date(agora.getTime() - cfg.atrasoMin * 60_000).toISOString()
  const desde = new Date(agora.getTime() - cfg.idadeMaxHoras * 3_600_000).toISOString()
  const { data, error } = await db
    .from("leads")
    .select("id, nome, telefone, tags, observacoes, criado_em, atualizado_em")
    .contains("tags", [TAG_FUNIL, TAG_QUALIFICADO])
    .lte("criado_em", ate)
    .gte("criado_em", desde)
    .order("criado_em", { ascending: true })
    .limit(20)
  if (error) {
    logger.error("[funil-bv] falha ao listar leads", { error: error.message })
    return { ...r, erros: 1 }
  }

  const canal = await canalAtivo()
  for (const lead of ((data ?? []) as LeadFunil[]).filter((l) => !temEstado(l.tags))) {
    r.analisados++
    const tags = lead.tags ?? []
    const telefone = telefoneComDdi(lead.telefone ?? "")
    if (!telefone || !canal) {
      await marcar(lead.id, tags, [TAG_ERRO])
      r.erros++
      continue
    }
    // Reserva o lead antes de enviar: duas execuções do cron nunca mandam o modelo duas vezes.
    const { data: reservado } = await db.from("leads").update({ tags: [...tags, TAG_ENVIANDO] }).eq("id", lead.id).eq("atualizado_em", lead.atualizado_em).select("id")
    if (!reservado?.length) continue
    const comReserva = [...tags, TAG_ENVIANDO]

    if (await jaFalouComigo(telefone, lead.id)) {
      await marcar(lead.id, comReserva, [TAG_PULOU], [TAG_ENVIANDO])
      r.pulados++
      continue
    }
    const variaveis = [primeiroNome(lead.nome), empresaDasObservacoes(lead.observacoes)]
    const env = await enviarModeloOficial(canal.slice("oficial:".length), telefone, cfg.modelo, cfg.idioma, variaveis)
    if (!env.ok) {
      logger.warn("[funil-bv] envio do modelo falhou", { leadId: lead.id, erro: env.erro })
      await marcar(lead.id, comReserva, [TAG_ERRO], [TAG_ENVIANDO])
      r.erros++
      continue
    }
    await registrarEnvioOficial({ instanceName: canal, telefone, texto: renderizarModelo(cfg.texto, variaveis), wamid: env.wamid })
    await marcar(lead.id, comReserva, [TAG_ENVIADO], [TAG_ENVIANDO])
    r.enviados++
  }
  return r
}

/** Texto para o prompt da IA: o que o lead respondeu no formulário (vem nas observações e tags). */
export function contextoDoFunil(lead: { tags?: string[] | null; observacoes?: string | null } | null): string {
  if (!lead || !(lead.tags ?? []).includes(TAG_FUNIL)) return ""
  const qualificado = (lead.tags ?? []).includes(TAG_QUALIFICADO)
  return [
    "CONTEXTO DO FUNIL: este contato preencheu o formulário do anúncio e já respondeu às perguntas abaixo. Não repita essas perguntas; use as respostas para personalizar e conduzir ao agendamento de uma reunião com o Guilherme.",
    lead.observacoes ? `Respostas do formulário: ${lead.observacoes}` : "",
    qualificado ? "Perfil: QUALIFICADO (decisor, faturamento e investimento compatíveis). Objetivo: marcar a reunião." : "Perfil: ainda não qualificado. Seja cordial e descubra melhor o momento antes de propor reunião.",
  ].filter(Boolean).join("\n")
}
