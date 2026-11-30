import { afterEach, describe, expect, it, vi } from "vitest"
import { atualizarStatusEnvio, processarEmailRecebido } from "@/lib/email/receber"
import { criarFakeDb } from "./fake-db"

const recebido = (extra: Record<string, unknown> = {}) => ({
  id: "re_in_1", from: "Ana Souza <Ana@Cliente.com>", to: ["Equipe <contato@mail.agencia.com.br>"], cc: [], received_for: ["contato@mail.agencia.com.br"],
  subject: "Quero um orçamento", text: "Olá, preciso de tráfego pago.", html: "<p>Olá</p>", message_id: "<M1@cliente.com>", headers: { "Message-ID": "<M1@cliente.com>" },
  created_at: "2026-11-30T12:00:00Z", attachments: [], ...extra,
})
const resendCom = (e: Record<string, unknown>, anexos: unknown[] = []) => ({
  emails: { receiving: { get: vi.fn(async () => ({ data: e, error: null })), attachments: { list: vi.fn(async () => ({ data: { data: anexos }, error: null })) } } },
})
afterEach(() => vi.unstubAllGlobals())

describe("processarEmailRecebido", () => {
  it("remetente desconhecido: cria conversa sem lead e conta como não lida (sem criar lead sozinho)", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const r = await processarEmailRecebido(db as never, resendCom(recebido()) as never, "re_in_1")
    expect(r).toMatchObject({ ok: true, duplicado: false })
    expect(tabelas.leads).toHaveLength(0)
    expect(tabelas.email_threads[0]).toMatchObject({ contact_email: "ana@cliente.com", contact_name: "Ana Souza", subject: "Quero um orçamento", subject_key: "quero um orçamento", lead_id: null, unread_count: 1, last_direction: "inbound" })
    expect(tabelas.email_messages[0]).toMatchObject({ direction: "inbound", resend_email_id: "re_in_1", message_id: "m1@cliente.com", from_email: "ana@cliente.com", status: "received" })
  })

  it("vincula o lead que já tem esse e-mail (sem diferença de caixa)", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [], email_messages: [], leads: [{ id: "lead-9", email: "ANA@cliente.com" }] })
    await processarEmailRecebido(db as never, resendCom(recebido()) as never, "re_in_1")
    expect(tabelas.email_threads[0].lead_id).toBe("lead-9")
  })

  it("idempotente: o mesmo e-mail reenviado pelo webhook não duplica", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const resend = resendCom(recebido())
    await processarEmailRecebido(db as never, resend as never, "re_in_1")
    const r2 = await processarEmailRecebido(db as never, resend as never, "re_in_1")
    expect(r2.duplicado).toBe(true)
    expect(tabelas.email_messages).toHaveLength(1)
    expect(tabelas.email_threads[0].unread_count).toBe(1)
    expect(resend.emails.receiving.get).toHaveBeenCalledTimes(1)
  })

  it("resposta com o token no endereço volta para a mesma conversa", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [{ id: "t1", token: "tok123456789", contact_email: "ana@cliente.com", subject: "Outro assunto", subject_key: "outro assunto", unread_count: 0 }], email_messages: [], leads: [] })
    const r = await processarEmailRecebido(db as never, resendCom(recebido({ to: ["contato+tok123456789@mail.agencia.com.br"], subject: "Assunto totalmente diferente" })) as never, "re_in_1")
    expect(r.threadId).toBe("t1")
    expect(tabelas.email_threads).toHaveLength(1)
  })

  it("resposta com In-Reply-To de um e-mail conhecido entra na conversa dele", async () => {
    const { db } = criarFakeDb({
      email_threads: [{ id: "t7", contact_email: "ana@cliente.com", subject: "Antigo", subject_key: "antigo", unread_count: 0 }],
      email_messages: [{ id: "m-prev", thread_id: "t7", message_id: "prev@cliente.com", direction: "inbound" }], leads: [],
    })
    const r = await processarEmailRecebido(db as never, resendCom(recebido({ subject: "Re: Sem relação", headers: { "In-Reply-To": "<PREV@cliente.com>", "References": "<x@y.com> <prev@cliente.com>" } })) as never, "re_in_1")
    expect(r.threadId).toBe("t7")
  })

  it("sem token nem cabeçalhos: mesmo contato e mesmo assunto (ignora Re:) reaproveita a conversa", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [{ id: "t3", contact_email: "ana@cliente.com", subject: "Quero um orçamento", subject_key: "quero um orçamento", unread_count: 2, last_message_at: new Date().toISOString() }], email_messages: [], leads: [] })
    const r = await processarEmailRecebido(db as never, resendCom(recebido({ subject: "RES: Quero um orçamento" })) as never, "re_in_1")
    expect(r.threadId).toBe("t3")
    expect(tabelas.email_threads[0].unread_count).toBe(3)
  })

  it("e-mail só-HTML vira texto; assunto diferente de outro contato cria conversa nova", async () => {
    const { db, tabelas } = criarFakeDb({ email_threads: [{ id: "t3", contact_email: "outro@x.com", subject: "Quero um orçamento", subject_key: "quero um orçamento", last_message_at: new Date().toISOString() }], email_messages: [], leads: [] })
    await processarEmailRecebido(db as never, resendCom(recebido({ text: null, html: "<p>Olá <b>time</b></p>" })) as never, "re_in_1")
    expect(tabelas.email_threads).toHaveLength(2)
    expect(tabelas.email_messages[0].text_body).toBe("Olá time")
  })

  it("guarda os anexos em storage privado e registra os metadados", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))))
    const { db, tabelas, uploads } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const anexos = [{ id: "a1", filename: "../brief final.pdf", content_type: "application/pdf", size: 3, content_disposition: "attachment", download_url: "https://signed.test/a1" }]
    await processarEmailRecebido(db as never, resendCom(recebido({ attachments: [{ id: "a1" }] }), anexos) as never, "re_in_1")
    expect(uploads).toHaveLength(1)
    expect(uploads[0].path).not.toContain("..")
    expect(tabelas.email_messages[0].attachments[0]).toMatchObject({ id: "a1", filename: "../brief final.pdf", size: 3, path: uploads[0].path })
  })

  it("falha da Resend ao buscar o e-mail: lança (o webhook devolve 500 e a Resend tenta de novo)", async () => {
    const { db } = criarFakeDb({ email_threads: [], email_messages: [], leads: [] })
    const resend = { emails: { receiving: { get: vi.fn(async () => ({ data: null, error: { message: "boom" } })), attachments: { list: vi.fn() } } } }
    await expect(processarEmailRecebido(db as never, resend as never, "re_x")).rejects.toThrow(/boom/)
  })
})

describe("atualizarStatusEnvio", () => {
  it("atualiza só e-mails enviados e põe motivo nas falhas", async () => {
    const { db, tabelas } = criarFakeDb({ email_messages: [{ id: "o1", direction: "outbound", resend_email_id: "re_o1", status: "sent" }, { id: "i1", direction: "inbound", resend_email_id: "re_i1", status: "received" }] })
    expect(await atualizarStatusEnvio(db as never, "email.delivered", "re_o1")).toBe(true)
    expect(tabelas.email_messages[0].status).toBe("delivered")
    await atualizarStatusEnvio(db as never, "email.bounced", "re_o1")
    expect(tabelas.email_messages[0]).toMatchObject({ status: "bounced" })
    expect(tabelas.email_messages[0].error).toMatch(/recusou/)
    await atualizarStatusEnvio(db as never, "email.delivered", "re_i1")
    expect(tabelas.email_messages[1].status).toBe("received")
    expect(await atualizarStatusEnvio(db as never, "email.opened", "re_o1")).toBe(false)
  })
})
