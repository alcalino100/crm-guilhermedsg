import { beforeEach, describe, expect, it, vi } from "vitest"
import { criarFakeDb } from "../email/fake-db"

let fake = criarFakeDb({})
const capi = vi.fn(async (_evento: Record<string, unknown>) => ({ ok: true }))
const capiEvento = vi.fn(async (_evento: Record<string, unknown>) => ({ ok: true }))
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from: (t: string) => fake.db.from(t) } }))
vi.mock("@/lib/meta/capi", () => ({ enviarLeadCapi: (e: Record<string, unknown>) => capi(e), enviarEventoCapi: (_n: string, e: Record<string, unknown>) => capiEvento(e) }))

import { OPTIONS, POST } from "@/app/api/public/lead/route"

const SITE = "https://www.guilhermegarciadsg.com.br"
let n = 0
const post = (corpo: unknown, headers: Record<string, string> = {}, bruto?: string) =>
  new Request("https://crm.test/api/public/lead", { method: "POST", headers: { "content-type": "application/json", origin: SITE, "x-forwarded-for": `9.9.${Math.floor(++n / 250)}.${n % 250}`, ...headers }, body: bruto ?? JSON.stringify(corpo) })
const ok = { nome: "Ana Souza", telefone: "(18) 99664-7087", consentimento: true, servico: "Landing Pages e Sites", mensagem: "Quero um site", event_id: "ev-123", pagina: "https://www.guilhermegarciadsg.com.br/", fbc: "fb.1.2.x", t: 8000 }

beforeEach(() => {
  process.env.LEAD_ALLOWED_ORIGINS = `${SITE}, https://guilhermegarciadsg.com.br`
  fake = criarFakeDb({ leads: [], auditoria: [], notificacoes: [] })
  capi.mockClear()
})

describe("OPTIONS /api/public/lead", () => {
  it("origem permitida: 204 com CORS; outra origem: 403", async () => {
    const a = await OPTIONS(new Request("https://crm.test/x", { method: "OPTIONS", headers: { origin: SITE } }))
    expect(a.status).toBe(204); expect(a.headers.get("access-control-allow-origin")).toBe(SITE)
    expect((await OPTIONS(new Request("https://crm.test/x", { method: "OPTIONS", headers: { origin: "https://malicioso.com" } }))).status).toBe(403)
  })
})

describe("POST /api/public/lead", () => {
  it("sucesso: cria o lead, devolve CORS e envia o Lead à Meta com o mesmo event_id do Pixel", async () => {
    const r = await POST(post(ok))
    expect(r.status).toBe(200)
    expect(r.headers.get("access-control-allow-origin")).toBe(SITE)
    expect(await r.json()).toEqual({ ok: true })
    expect(fake.tabelas.leads).toHaveLength(1)
    expect(capi).toHaveBeenCalledTimes(1)
    expect(capi.mock.calls[0][0]).toMatchObject({ event_id: "ev-123", event_source_url: "https://www.guilhermegarciadsg.com.br/", telefone: "5518996647087", fbc: "fb.1.2.x" })
  })

  it("origem não permitida ou ausente: 403 e nada gravado", async () => {
    expect((await POST(post(ok, { origin: "https://malicioso.com" }))).status).toBe(403)
    const semOrigem = new Request("https://crm.test/x", { method: "POST", body: JSON.stringify(ok) })
    expect((await POST(semOrigem)).status).toBe(403)
    expect(fake.tabelas.leads).toHaveLength(0)
  })

  it("sem LEAD_ALLOWED_ORIGINS configurado: recusa tudo", async () => {
    delete process.env.LEAD_ALLOWED_ORIGINS
    expect((await POST(post(ok))).status).toBe(403)
  })

  it("exige consentimento, telefone válido e JSON válido: 400", async () => {
    expect((await POST(post({ ...ok, consentimento: false }))).status).toBe(400)
    expect((await POST(post({ ...ok, telefone: "123" }))).status).toBe(400)
    expect((await POST(post(null, {}, "não é json"))).status).toBe(400)
    expect(fake.tabelas.leads).toHaveLength(0)
  })

  it("robôs: isca preenchida ou envio rápido demais respondem ok, mas não gravam nem avisam a Meta", async () => {
    expect((await POST(post({ ...ok, hp: "http://spam" }))).status).toBe(200)
    expect((await POST(post({ ...ok, t: 300 }))).status).toBe(200)
    expect(fake.tabelas.leads).toHaveLength(0)
    expect(capi).not.toHaveBeenCalled()
  })

  it("corpo grande demais: 413", async () => {
    expect((await POST(post({ ...ok, mensagem: "x".repeat(1990) }, {}, JSON.stringify({ ...ok, lixo: "y".repeat(25_000) })))).status).toBe(413)
  })

  it("limite por IP: a 7ª tentativa em 10 minutos recebe 429", async () => {
    const ip = { "x-forwarded-for": "7.7.7.7" }
    const codigos: number[] = []
    for (let i = 0; i < 7; i++) codigos.push((await POST(post({ ...ok, telefone: `(18) 9966${i}-7087` }, ip))).status)
    expect(codigos.slice(0, 6).every((c) => c === 200)).toBe(true)
    expect(codigos[6]).toBe(429)
  })

  it("contato repetido (mesmo telefone): ok, sem lead duplicado e sem novo evento à Meta", async () => {
    await POST(post(ok)); capi.mockClear()
    const r = await POST(post({ ...ok, telefone: "5518996647087" }))
    expect(r.status).toBe(200)
    expect(fake.tabelas.leads).toHaveLength(1)
    expect(capi).not.toHaveBeenCalled()
  })
})
