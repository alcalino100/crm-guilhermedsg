/**
 * Custos da API oficial do WhatsApp (Meta). Funções puras, seguras para o navegador.
 *
 * Regras da Meta (cobrança por mensagem ENTREGUE, desde jul/2025):
 *  - marketing, utility e authentication são cobradas por categoria do modelo;
 *  - mensagens de serviço (resposta dentro da janela de 24h) são gratuitas;
 *  - modelos de utilidade enviados dentro da janela de 24h aberta são gratuitos.
 * A Meta informa a categoria e se foi cobrável no status da mensagem (campo `pricing`).
 * Sem esse dado (histórico), tratamos texto livre como serviço (R$ 0).
 *
 * As tarifas abaixo são ESTIMATIVAS em R$ e podem ser ajustadas na tela; confirme no
 * WhatsApp Manager › Cobrança (tabela oficial: developers.facebook.com/documentation/business-messaging/whatsapp/pricing).
 */
export type CategoriaCobranca = "marketing" | "utility" | "authentication" | "service"
export const CATEGORIAS: CategoriaCobranca[] = ["marketing", "utility", "authentication", "service"]
export type Tarifas = Record<CategoriaCobranca, number>

export const ROTULO_CATEGORIA: Record<CategoriaCobranca, string> = {
  marketing: "Marketing",
  utility: "Utilidade",
  authentication: "Autenticação",
  service: "Serviço (janela 24h)",
}

/** Estimativas em R$ por mensagem entregue (Brasil). */
export const TARIFAS_PADRAO: Tarifas = { marketing: 0.35, utility: 0.045, authentication: 0.17, service: 0 }

export type LinhaMensagem = { categoria_cobranca: string | null; cobravel: boolean | null; status_entrega: string | null }

export function normalizarCategoria(c: string | null | undefined): CategoriaCobranca {
  const v = (c ?? "").toLowerCase()
  if (v === "marketing" || v === "utility" || v === "authentication") return v
  return "service" // service, referral_conversion, free ou desconhecido → sem custo
}

export type Contagem = Record<CategoriaCobranca, { enviadas: number; entregues: number; cobradas: number }>

export function contagemVazia(): Contagem {
  const z = () => ({ enviadas: 0, entregues: 0, cobradas: 0 })
  return { marketing: z(), utility: z(), authentication: z(), service: z() }
}

/** Soma as mensagens enviadas por categoria. Só "entregue/lida" é cobrada pela Meta. */
export function contar(linhas: LinhaMensagem[]): Contagem {
  const c = contagemVazia()
  for (const l of linhas) {
    const cat = normalizarCategoria(l.categoria_cobranca)
    c[cat].enviadas++
    const entregue = l.status_entrega === "delivered" || l.status_entrega === "read"
    if (entregue) {
      c[cat].entregues++
      if (cat !== "service" && l.cobravel !== false) c[cat].cobradas++
    }
  }
  return c
}

export function custoTotal(c: Contagem, t: Tarifas): { porCategoria: Record<CategoriaCobranca, number>; total: number } {
  const porCategoria = { marketing: 0, utility: 0, authentication: 0, service: 0 } as Record<CategoriaCobranca, number>
  let total = 0
  for (const k of CATEGORIAS) {
    porCategoria[k] = c[k].cobradas * (Number.isFinite(t[k]) ? t[k] : 0)
    total += porCategoria[k]
  }
  return { porCategoria, total }
}

/** Projeção do mês: ritmo médio dos dias decorridos × dias do mês. */
export function projetarMes(custoAteHoje: number, diaDoMes: number, diasNoMes: number): number {
  if (diaDoMes <= 0) return 0
  return (custoAteHoje / diaDoMes) * diasNoMes
}

export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: n < 1 ? 2 : 2 })
