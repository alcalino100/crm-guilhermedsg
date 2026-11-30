import { describe, expect, it } from "vitest"
import { capturaSchema, capturarLead, classificarOrigem, origensPermitidas, telefoneBR, type DadosCaptura } from "@/lib/leads/captura"
import { criarFakeDb } from "../email/fake-db"

const base = { nome: "Ana Souza", telefone: "(18) 99664-7087", consentimento: true as const }
const dados = (extra: Partial<DadosCaptura> = {}): DadosCaptura => capturaSchema.parse({ ...base, ...extra })

describe("telefoneBR", () => {
  it("aceita formatos comuns e devolve 55+DDD+número", () => {
    for (const ok of ["(18) 99664-7087", "18996647087", "+55 18 99664-7087", "5518996647087", "18 3333-4444"])
      expect(telefoneBR(ok)).toMatch(/^55\d{10,11}$/)
    expect(telefoneBR("(18) 99664-7087")).toBe("5518996647087")
    expect(telefoneBR("1833334444")).toBe("551833334444")
  })
  it("recusa o que não é telefone brasileiro", () => {
    for (const ruim of ["", "123", "00000000000", "11111111111", "(05) 99999-9999", "18 8664-70871", "abc", "(18) 89664-7087"]) expect(telefoneBR(ruim)).toBeNull()
  })
})

describe("origem e schema", () => {
  it("classifica tráfego pago, Instagram e demais", () => {
    expect(classificarOrigem({ fbclid: "abc" })).toBe("Tráfego Pago")
    expect(classificarOrigem({ utm_medium: "CPC" })).toBe("Tráfego Pago")
    expect(classificarOrigem({ utm_source: "instagram", utm_medium: "social" })).toBe("Instagram")
    expect(classificarOrigem({})).toBe("Outro")
  })
  it("exige nome, telefone e consentimento; valida e-mail", () => {
    expect(capturaSchema.safeParse({ ...base, consentimento: false }).success).toBe(false)
    expect(capturaSchema.safeParse({ nome: "A", telefone: "x", consentimento: true }).success).toBe(false)
    expect(capturaSchema.safeParse({ ...base, email: "invalido" }).success).toBe(false)
    expect(capturaSchema.safeParse({ ...base, email: "" }).success).toBe(true)
  })
  it("lê as origens permitidas do ambiente; vazio = nenhuma", () => {
    expect(origensPermitidas({ LEAD_ALLOWED_ORIGINS: "https://a.com/, https://b.com" })).toEqual(["https://a.com", "https://b.com"])
    expect(origensPermitidas({})).toEqual([])
  })
})

describe("capturarLead", () => {
  it("cria o lead com origem, utm, consentimento, tag do site, auditoria e aviso para gestores", async () => {
    const { db, tabelas } = criarFakeDb({ leads: [], auditoria: [], notificacoes: [] })
    const r = await capturarLead(db as never, dados({ servico: "Landing Pages e Sites", mensagem: "Quero um site", fbclid: "x", utm_campaign: "black", utm_term: "conj1", utm_content: "ad9", fbc: "fb.1.2.x", fbp: "fb.1.3.y", email: "ana@x.com" }), { ip: "1.2.3.4", ua: "UA" })
    expect(r).toMatchObject({ ok: true, novo: true })
    expect(tabelas.leads[0]).toMatchObject({ nome: "Ana Souza", telefone: "5518996647087", email: "ana@x.com", origem: "Tráfego Pago", status: "novo", tags: ["site"], consentimento_contato: true, utm_campaign: "black", utm_adset: "conj1", utm_ad: "ad9", fbc: "fb.1.2.x", fbp: "fb.1.3.y", client_ip: "1.2.3.4", referencia_imovel: "Landing Pages e Sites" })
    expect(tabelas.leads[0].observacoes).toContain("Quero um site")
    expect(tabelas.auditoria[0]).toMatchObject({ tipo: "criacao", usuario_nome: "Site" })
    expect(tabelas.notificacoes[0]).toMatchObject({ para_role: "gestor", titulo: "Novo lead do site" })
  })

  it("telefone inválido: 400 e nada gravado", async () => {
    const { db, tabelas } = criarFakeDb({ leads: [] })
    expect(await capturarLead(db as never, dados({ telefone: "123456789" }))).toMatchObject({ ok: false, status: 400 })
    expect(tabelas.leads).toHaveLength(0)
  })

  it("mesmo telefone em outro formato: não duplica, anexa o contato ao lead existente", async () => {
    const { db, tabelas } = criarFakeDb({ leads: [{ id: "L1", nome: "Ana", telefone: "(18) 99664-7087", observacoes: "Primeiro contato" }], notificacoes: [] })
    const r = await capturarLead(db as never, dados({ telefone: "+55 18 99664 7087", mensagem: "Voltei" }))
    expect(r).toMatchObject({ ok: true, leadId: "L1", novo: false })
    expect(tabelas.leads).toHaveLength(1)
    expect(tabelas.leads[0].observacoes).toContain("Primeiro contato")
    expect(tabelas.leads[0].observacoes).toContain("Voltei")
    expect(tabelas.notificacoes[0].titulo).toBe("Lead voltou a contatar")
  })

  it("não confunde telefones diferentes com os mesmos 8 últimos dígitos", async () => {
    const { db, tabelas } = criarFakeDb({ leads: [{ id: "L2", nome: "Outro", telefone: "5519996647087", observacoes: "" }], auditoria: [], notificacoes: [] })
    const r = await capturarLead(db as never, dados())
    expect(r).toMatchObject({ ok: true, novo: true })
    expect(tabelas.leads).toHaveLength(2)
  })

  it("envio simultâneo (índice único): vira recontato, sem erro", async () => {
    const { db, tabelas } = criarFakeDb({ leads: [], notificacoes: [] })
    const original = db.from
    let primeira = true
    ;(db as { from: unknown }).from = (t: string) => {
      if (t === "leads" && primeira) {
        const q = original(t)
        return { ...q, select: q.select, or: q.or, order: q.order, limit: q.limit, insert: () => ({ select: () => ({ single: async () => { primeira = false; tabelas.leads.push({ id: "R", nome: "Ana", telefone: "5518996647087", observacoes: "" }); return { data: null, error: { code: "23505" } } } }) }) }
      }
      return original(t)
    }
    const r = await capturarLead(db as never, dados())
    expect(r).toMatchObject({ ok: true, leadId: "R", novo: false })
  })
})
