import { beforeEach, describe, expect, it, vi } from "vitest"

const verify = vi.fn()
const processar = vi.fn()
const status = vi.fn()
vi.mock("@/lib/email/resend", () => ({ getResend: () => ({ webhooks: { verify } }), configEmail: () => ({}), replyToDaConversa: () => undefined }))
vi.mock("@/lib/email/receber", () => ({ processarEmailRecebido: (...a: unknown[]) => processar(...a), atualizarStatusEnvio: (...a: unknown[]) => status(...a) }))
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: {} }))

import { POST } from "@/app/api/email/webhook/route"

const req = (corpo: unknown = { x: 1 }, headers: Record<string, string> = { "svix-id": "msg_1", "svix-timestamp": "1", "svix-signature": "v1,abc" }) =>
  new Request("https://crm.test/api/email/webhook", { method: "POST", headers, body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) })

beforeEach(() => {
  process.env.RESEND_WEBHOOK_SECRET = "whsec_teste"
  verify.mockReset(); processar.mockReset(); status.mockReset()
})

describe("POST /api/email/webhook", () => {
  it("sem segredo configurado: 503 e não processa nada", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET
    expect((await POST(req())).status).toBe(503)
    expect(verify).not.toHaveBeenCalled()
  })

  it("assinatura inválida: 401 e não processa", async () => {
    verify.mockImplementation(() => { throw new Error("bad signature") })
    expect((await POST(req())).status).toBe(401)
    expect(processar).not.toHaveBeenCalled()
  })

  it("passa o corpo BRUTO e os cabeçalhos Svix para a verificação", async () => {
    verify.mockReturnValue({ type: "email.sent", data: {} })
    await POST(req('{"type":"email.sent"}'))
    expect(verify).toHaveBeenCalledWith({ payload: '{"type":"email.sent"}', headers: { id: "msg_1", timestamp: "1", signature: "v1,abc" }, webhookSecret: "whsec_teste" })
  })

  it("email.received: grava o e-mail pelo id", async () => {
    verify.mockReturnValue({ type: "email.received", data: { email_id: "re_1" } })
    processar.mockResolvedValue({ ok: true, duplicado: false, threadId: "t" })
    const r = await POST(req())
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ ok: true, duplicado: false })
    expect(processar.mock.calls[0][2]).toBe("re_1")
  })

  it("entregue/devolvido/falha: atualiza o status do e-mail enviado", async () => {
    verify.mockReturnValue({ type: "email.bounced", data: { email_id: "re_2", bounce: { message: "caixa cheia" } } })
    expect((await POST(req())).status).toBe(200)
    expect(status).toHaveBeenCalledWith({}, "email.bounced", "re_2", "caixa cheia")
  })

  it("evento que não interessa (ex.: aberto): 200 e ignora", async () => {
    verify.mockReturnValue({ type: "email.opened", data: { email_id: "re_3" } })
    const r = await POST(req())
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ ignorado: "email.opened" })
    expect(processar).not.toHaveBeenCalled(); expect(status).not.toHaveBeenCalled()
  })

  it("falha ao processar: 500 sem vazar detalhes (a Resend tenta de novo)", async () => {
    verify.mockReturnValue({ type: "email.received", data: { email_id: "re_4" } })
    processar.mockRejectedValue(new Error("senha do banco: segredo"))
    vi.spyOn(console, "error").mockImplementation(() => {})
    const r = await POST(req())
    expect(r.status).toBe(500)
    expect(JSON.stringify(await r.json())).not.toContain("segredo")
  })
})
