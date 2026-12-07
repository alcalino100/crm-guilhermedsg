import { z } from "zod"
import { normalizePhone } from "@/lib/labels"

// Captura de leads vindos de formulários públicos (site institucional). Lógica pura com banco injetado, para testar sem rede.
export type Db = { from: (t: string) => any }

const curto = (n: number) => z.string().trim().max(n).optional()

export const capturaSchema = z.object({
  nome: z.string().trim().min(2, "Informe o seu nome.").max(120),
  telefone: z.string().trim().min(8, "Informe um telefone válido.").max(30),
  email: z.string().trim().max(254).email("E-mail inválido.").optional().or(z.literal("")),
  servico: curto(80),
  mensagem: curto(2000),
  consentimento: z.literal(true, { message: "É preciso aceitar o contato para enviar." }),
  pagina: curto(500), referrer: curto(500),
  utm_source: curto(200), utm_medium: curto(200), utm_campaign: curto(200), utm_term: curto(200), utm_content: curto(200),
  fbclid: curto(500), fbc: curto(300), fbp: curto(300),
  event_id: curto(100),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(), // etiquetas extras (ex.: "funil-ga", "qualificado")
  hp: curto(200), // isca para robôs: humano nunca preenche
  t: z.number().int().min(0).max(86_400_000).optional(), // tempo (ms) que o formulário ficou aberto
})
export type DadosCaptura = z.infer<typeof capturaSchema>

/** "site" sempre; as extras só com letras, números, "-", "_", ":" e ".", sem repetir. */
export function tagsDoLead(d: Pick<DadosCaptura, "tags">): string[] {
  const extras = (d.tags ?? []).map((t) => t.toLowerCase()).filter((t) => /^[a-z0-9_:.\-]+$/.test(t))
  return [...new Set(["site", ...extras])]
}

/** Lista de origens (CORS) aceitas, vinda de LEAD_ALLOWED_ORIGINS (separadas por vírgula). Vazia = recusa tudo. */
export function origensPermitidas(env: Record<string, string | undefined> = process.env): string[] {
  return (env.LEAD_ALLOWED_ORIGINS || "").split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean)
}

/** Telefone BR → "55" + DDD + número, só dígitos (formato do WhatsApp). null se não parecer um telefone brasileiro. */
export function telefoneBR(bruto: string): string | null {
  let d = String(bruto ?? "").replace(/\D/g, "")
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2)
  if (d.length !== 10 && d.length !== 11) return null
  if (Number(d.slice(0, 2)) < 11) return null // DDD inválido
  if (d.length === 11 && d[2] !== "9") return null // celular com 11 dígitos começa com 9
  if (/^(\d)\1+$/.test(d)) return null // 00000000000, 11111111111...
  return `55${d}`
}

export type OrigemLead = "Tráfego Pago" | "Instagram" | "Outro"
export function classificarOrigem(d: Pick<DadosCaptura, "fbclid" | "fbc" | "utm_source" | "utm_medium" | "utm_campaign">): OrigemLead {
  const medio = (d.utm_medium || "").toLowerCase()
  const fonte = (d.utm_source || "").toLowerCase()
  if (d.fbclid || d.fbc || d.utm_campaign || /cpc|paid|ppc|ads|pago/.test(medio)) return "Tráfego Pago"
  if (/instagram|^ig$/.test(fonte)) return "Instagram"
  return "Outro"
}

const dataBR = () => new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })

export function montarObservacoes(d: DadosCaptura, titulo = "Formulário do site"): string {
  const linhas = [`[${titulo} — ${dataBR()}]`]
  if (d.servico) linhas.push(`Serviço de interesse: ${d.servico}`)
  if (d.mensagem) linhas.push(`Mensagem: ${d.mensagem}`)
  if (d.pagina) linhas.push(`Página: ${d.pagina}`)
  const utm = [d.utm_source && `source=${d.utm_source}`, d.utm_medium && `medium=${d.utm_medium}`, d.utm_campaign && `campaign=${d.utm_campaign}`].filter(Boolean)
  if (utm.length) linhas.push(`UTM: ${utm.join(" · ")}`)
  return linhas.join("\n")
}

async function leadPorTelefone(db: Db, telefone55: string): Promise<{ id: string; nome: string; observacoes: string | null } | null> {
  const semDdi = telefone55.slice(2)
  const variantes = [...new Set([telefone55, semDdi, telefone55.slice(-8)])]
  // telefone_normalizado = só dígitos (coluna gerada): acha o lead mesmo que o telefone esteja salvo como "(18) 99664-7087".
  const filtro = [telefone55, semDdi].map((v) => `telefone_normalizado.eq.${v}`).concat(variantes.map((v) => `telefone.ilike.%${v}%`)).join(",")
  const { data } = await db.from("leads").select("id, nome, telefone, observacoes").or(filtro).order("criado_em", { ascending: false }).limit(30)
  const comp = normalizePhone(telefone55)
  return (data ?? []).find((l: { telefone: string }) => normalizePhone(l.telefone) === comp) ?? null
}

export type ResultadoCaptura = { ok: true; leadId: string; novo: boolean } | { ok: false; status: number; erro: string }

/** Cria o lead (ou registra o novo contato num lead que já tem esse telefone). Nunca vaza se o telefone já existia. */
export async function capturarLead(db: Db, d: DadosCaptura, ctx: { ip?: string | null; ua?: string | null } = {}): Promise<ResultadoCaptura> {
  const tel = telefoneBR(d.telefone)
  if (!tel) return { ok: false, status: 400, erro: "Informe um telefone com DDD, por exemplo (18) 99999-9999." }

  const existente = await leadPorTelefone(db, tel)
  if (existente) return registrarRecontato(db, existente, d)

  const origem = classificarOrigem(d)
  const { data, error } = await db.from("leads").insert({
    nome: d.nome, telefone: tel, email: d.email || "", origem, status: "novo", temperatura: "morno",
    referencia_imovel: d.servico || "", referencias: [], tags: tagsDoLead(d),
    observacoes: montarObservacoes(d), consentimento_contato: true,
    utm_campaign: d.utm_campaign || null, utm_adset: d.utm_term || null, utm_ad: d.utm_content || null,
    fbc: d.fbc || null, fbp: d.fbp || null, client_ip: ctx.ip || null, client_ua: ctx.ua?.slice(0, 400) || null,
  }).select("id").single()

  if (error) {
    // dois envios ao mesmo tempo: o índice único do telefone segura o segundo
    if (error.code === "23505") { const ja = await leadPorTelefone(db, tel); if (ja) return registrarRecontato(db, ja, d) }
    return { ok: false, status: 500, erro: "Não foi possível registrar o contato agora." }
  }

  const aviso = `Novo lead pelo site: ${d.nome}${d.servico ? ` (${d.servico})` : ""}`
  await db.from("auditoria").insert({ lead_id: data.id, lead_nome: d.nome, usuario_nome: "Site", tipo: "criacao", descricao: `Lead criado pelo formulário do site${d.servico ? ` — ${d.servico}` : ""}` })
  await db.from("notificacoes").insert({ texto: aviso, mensagem: aviso, titulo: "Novo lead do site", tipo: "geral", para_role: "gestor", lead_id: data.id, modulo: "vendas", origem: "sistema" })
  return { ok: true, leadId: data.id, novo: true }
}

async function registrarRecontato(db: Db, lead: { id: string; nome: string; observacoes: string | null }, d: DadosCaptura): Promise<ResultadoCaptura> {
  const obs = `${lead.observacoes ? `${lead.observacoes}\n\n` : ""}${montarObservacoes(d, "Novo contato pelo site")}`.slice(-6000)
  await db.from("leads").update({ observacoes: obs, atualizado_em: new Date().toISOString() }).eq("id", lead.id)
  const aviso = `${lead.nome} entrou em contato de novo pelo site`
  await db.from("notificacoes").insert({ texto: aviso, mensagem: aviso, titulo: "Lead voltou a contatar", tipo: "geral", para_role: "gestor", lead_id: lead.id, modulo: "vendas", origem: "sistema" })
  return { ok: true, leadId: lead.id, novo: false }
}
