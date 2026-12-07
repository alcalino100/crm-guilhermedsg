import { db } from "./inbox-common"
import { chamarClaude, CLAUDE_MODELO_RAPIDO } from "./claude"

/** Memória consultiva por conversa: fatos do cliente que a IA vai acumulando e relê a cada resposta. */
export type Memoria = {
  nicho?: string
  publico_ideal?: string
  servico_interesse?: string
  orcamento?: string
  momento?: string
  escala?: string
  decisor?: string
  objecoes?: string[]
  proximo_passo?: string
  observacoes?: string
}

const CAMPOS_TEXTO = ["nicho", "publico_ideal", "servico_interesse", "orcamento", "momento", "escala", "decisor", "proximo_passo", "observacoes"] as const
const ROTULOS: Record<string, string> = {
  nicho: "Nicho/negócio", publico_ideal: "Público ideal", servico_interesse: "Serviço de interesse", orcamento: "Orçamento/investimento",
  momento: "Momento", escala: "Potencial de escala", decisor: "Decisor", proximo_passo: "Próximo passo", observacoes: "Observações",
}

/** Junta a memória antiga com o que foi extraído agora: valor novo preenchido vence; vazio nunca apaga o que já se sabe. */
export function mesclarMemoria(antiga: Memoria, nova: Memoria): Memoria {
  const out: Memoria = { ...antiga }
  for (const k of CAMPOS_TEXTO) {
    const v = typeof nova[k] === "string" ? nova[k]!.trim() : ""
    if (v) out[k] = v.slice(0, 300)
  }
  const objs = [...(antiga.objecoes ?? []), ...(nova.objecoes ?? [])].map((o) => String(o).trim()).filter(Boolean)
  const unicas = Array.from(new Set(objs)).slice(-6)
  if (unicas.length) out.objecoes = unicas
  return out
}

/** Lê o JSON devolvido pelo modelo (aceita cerca de código e texto em volta). */
export function interpretarMemoria(texto: string): Memoria {
  const m = String(texto ?? "").match(/\{[\s\S]*\}/)
  if (!m) return {}
  try {
    const j = JSON.parse(m[0]) as Record<string, unknown>
    const out: Memoria = {}
    for (const k of CAMPOS_TEXTO) if (typeof j[k] === "string" && j[k]) out[k] = j[k] as string
    if (Array.isArray(j.objecoes)) out.objecoes = j.objecoes.filter((o): o is string => typeof o === "string")
    return out
  } catch {
    return {}
  }
}

export function memoriaParaPrompt(m: Memoria): string {
  const linhas: string[] = []
  for (const k of CAMPOS_TEXTO) if (m[k]) linhas.push(`- ${ROTULOS[k]}: ${m[k]}`)
  if (m.objecoes?.length) linhas.push(`- Objeções levantadas: ${m.objecoes.join("; ")}`)
  if (!linhas.length) return ""
  return `# MEMÓRIA DESTA CONVERSA (o que você já sabe deste cliente)\n${linhas.join("\n")}\nUse isso para não repetir perguntas já respondidas e para personalizar a conversa. Só pergunte o que ainda falta.`
}

export async function carregarMemoria(aiId: string, telefone: string): Promise<Memoria> {
  try {
    const { data } = await db().from("ai_memoria_conversa").select("fatos").eq("ai_id", aiId).eq("telefone", telefone).maybeSingle()
    return ((data as { fatos?: Memoria } | null)?.fatos ?? {}) as Memoria
  } catch {
    return {}
  }
}

const SISTEMA_EXTRACAO = `Você extrai fatos de uma conversa comercial de uma agência de marketing. Responda SOMENTE com um JSON, sem texto extra.
Campos (strings curtas em português; omita o que não foi dito, nunca invente): nicho, publico_ideal, servico_interesse, orcamento, momento, escala, decisor, proximo_passo, observacoes, objecoes (lista de strings).
"orcamento": quanto a pessoa diz poder investir. "momento": situação atual/urgência. "escala": potencial de crescimento do negócio. "decisor": quem decide.`

/** Atualiza a memória depois de cada resposta. Best-effort: nunca derruba o atendimento. */
export async function atualizarMemoria(p: { aiId: string; telefone: string; leadId?: string; mensagemCliente: string; respostaIa: string }): Promise<void> {
  try {
    const { data: ag } = await db().from("ai_agents").select("api_token").eq("id", p.aiId).maybeSingle()
    const apiKey = (ag as { api_token?: string } | null)?.api_token
    if (!apiKey || !p.mensagemCliente.trim()) return
    const antiga = await carregarMemoria(p.aiId, p.telefone)
    const r = await chamarClaude({
      apiKey,
      model: CLAUDE_MODELO_RAPIDO,
      system: SISTEMA_EXTRACAO,
      messages: [{
        role: "user",
        content: `Memória atual: ${JSON.stringify(antiga)}\n\nCliente disse: ${p.mensagemCliente}\nNós respondemos: ${p.respostaIa}\n\nDevolva o JSON com o que o CLIENTE revelou agora (só o novo).`,
      }],
      maxTokens: 400,
      temperature: 0,
      timeoutMs: 15000,
      maxRetries: 1,
    })
    const nova = interpretarMemoria(r.texto)
    if (!Object.keys(nova).length) return
    const fatos = mesclarMemoria(antiga, nova)
    await db().from("ai_memoria_conversa").upsert({ ai_id: p.aiId, telefone: p.telefone, lead_id: p.leadId ?? null, fatos, atualizado_em: new Date().toISOString() }, { onConflict: "ai_id,telefone" })
  } catch {
    /* memória é best-effort */
  }
}
