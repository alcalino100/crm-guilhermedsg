import { describe, expect, it, vi } from "vitest"
import { enviarEmail } from "@/lib/email/enviar"
import { configEmail } from "@/lib/email/resend"
import { criarFakeDb } from "./fake-db"

const cfg = configEmail({ EMAIL_DOMAIN: "mail.agencia.com.br", EMAIL_FROM_NAME: "GA Gestão de Tráfego" })
const autor = { id: "u1", nome: "Guilherme" }
const resendOk = () => ({ emails: { send: vi.fn(async () => ({ data: { id: "re_123" }, error: null })) } })

describe("configEmail", () => {
  it("monta remetente e Reply-To só a partir do ambiente", () => {
    expect(cfg.from).toBe("GA Gestão de Tráfego <contato@mail.agencia.com.br>")
    expect(cfg.fromEmail).toBe("contato@mail.agencia.com.br")
    expect(configEmail({}).from).toBe("")
  })
})

describe("enviarEmail", () => {
  it("novo e-mail: cria conversa, registra e envia com Reply-To com token", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [], email_messages: [], leads: [{ id: "lead-1", email: "Cliente@Empresa.com" }] })
    const resend = resendOk()
    const r = await enviarEmail(db as never, resend as never, cfg, { para: "cliente@empresa.com", assunto: "Proposta", texto: "Olá!", autor })
    expect(r.ok).toBe(true)
    const t = tabelas.email_threads[0]
    expect(t).toMatchObject({ contact_email: "cliente@empresa.com", subject: "Proposta", lead_id: "lead-1", last_direction: "outbound", unread_count: 0 })
    const [payload, opts] = resend.emails.send.mock.calls[0] as unknown as [Record<string, any>, { idempotencyKey: string }]
    expect(payload).toMatchObject({ from: cfg.from, to: ["cliente@empresa.com"], subject: "Proposta", replyTo: `contato+${t.token}@mail.agencia.com.br`, tags: [{ name: "thread", value: t.token }] })
    expect(payload.headers).toBeUndefined()
    expect(payload.text).toContain("Guilherme")
    expect(opts.idempotencyKey).toBe(`crm-email-${tabelas.email_messages[0].id}`)
    expect(tabelas.email_messages[0]).toMatchObject({ direction: "outbound", status: "sent", resend_email_id: "re_123", sent_by: "u1" })
  })

  it("resposta: Re:, destino do contato e cadeia In-Reply-To/References", async () => {
    const { db, tabelas } = criarFakeDb({
      email_threads: [{ id: "t1", token: "tok123456789", subject: "Orçamento", contact_email: "ana@x.com" }],
      email_messages: [{ id: "m0", thread_id: "t1", direction: "inbound", message_id: "abc@x.com", refs: "<antes@x.com>", created_at: "2026-11-01T10:00:00Z" }],
    })
    const resend = resendOk()
    const r = await enviarEmail(db as never, resend as never, cfg, { threadId: "t1", texto: "Segue o orçamento.", autor })
    expect(r.ok).toBe(true)
    const [p] = resend.emails.send.mock.calls[0] as unknown as [Record<string, any>]
    expect(p).toMatchObject({ to: ["ana@x.com"], subject: "Re: Orçamento", replyTo: "contato+tok123456789@mail.agencia.com.br" })
    expect(p.headers).toEqual({ "In-Reply-To": "<abc@x.com>", References: "<antes@x.com> <abc@x.com>" })
    expect(tabelas.email_messages.find((m) => m.direction === "outbound")).toMatchObject({ in_reply_to: "abc@x.com" })
  })

  it("escapa HTML digitado (sem XSS no e-mail enviado)", async () => {
    const { db } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const resend = resendOk()
    await enviarEmail(db as never, resend as never, cfg, { para: "a@b.com", assunto: "x", texto: "<script>alert(1)</script>", autor: { id: "u", nome: "<b>Eu</b>" } })
    const [p] = resend.emails.send.mock.calls[0] as unknown as [Record<string, any>]
    expect(p.html).not.toContain("<script>")
    expect(p.html).not.toContain("<b>Eu</b>")
    expect(p.html).toContain("&lt;script&gt;")
  })

  it("falha da Resend: marca a mensagem como falhou e devolve 502", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const resend = { emails: { send: vi.fn(async () => ({ data: null, error: { message: "domínio não verificado" } })) } }
    const r = await enviarEmail(db as never, resend as never, cfg, { para: "a@b.com", assunto: "x", texto: "oi", autor })
    expect(r).toMatchObject({ ok: false, status: 502 })
    expect(tabelas.email_messages[0]).toMatchObject({ status: "failed", error: "domínio não verificado" })
  })

  it("valida: sem configuração 503; destino inválido, texto vazio e assunto ausente 400; conversa inexistente 404", async () => {
    const { db } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const resend = resendOk()
    const base = { para: "a@b.com", assunto: "x", texto: "oi", autor }
    expect(await enviarEmail(db as never, resend as never, configEmail({}), base)).toMatchObject({ ok: false, status: 503 })
    expect(await enviarEmail(db as never, resend as never, cfg, { ...base, para: "invalido" })).toMatchObject({ ok: false, status: 400 })
    expect(await enviarEmail(db as never, resend as never, cfg, { ...base, texto: "  " })).toMatchObject({ ok: false, status: 400 })
    expect(await enviarEmail(db as never, resend as never, cfg, { ...base, assunto: "" })).toMatchObject({ ok: false, status: 400 })
    expect(await enviarEmail(db as never, resend as never, cfg, { ...base, threadId: "nao-existe" })).toMatchObject({ ok: false, status: 404 })
    expect(resend.emails.send).not.toHaveBeenCalled()
  })
})
