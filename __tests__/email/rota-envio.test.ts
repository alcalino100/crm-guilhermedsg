import { beforeEach, describe, expect, it, vi } from "vitest"
import { criarFakeDb } from "./fake-db"

const enviar = vi.fn(async () => ({ data: { id: "re_9" }, error: null }))
let fake = criarFakeDb({})
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from: (t: string) => fake.db.from(t), storage: undefined } }))
vi.mock("@/lib/email/resend", async () => {
  const real = await vi.importActual<typeof import("@/lib/email/resend")>("@/lib/email/resend")
  return { ...real, getResend: () => ({ emails: { send: enviar } }) }
})

import { assinarSessao, COOKIE_SESSAO } from "@/lib/auth/sessao"
import { POST } from "@/app/api/email/send/route"
import { PATCH } from "@/app/api/email/threads/[id]/route"

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const U = { gestor: UUID(1), visitante: UUID(2), inativo: UUID(3) }
const como = (quem: keyof typeof U | null, corpo: unknown, url = "/api/email/send", metodo = "POST") => {
  const role = quem === "visitante" ? "visitante" : "gestor"
  const cookie: Record<string, string> = quem ? { cookie: `${COOKIE_SESSAO}=${assinarSessao({ id: U[quem], role })}` } : {}
  return new Request(`https://crm.test${url}`, { method: metodo, headers: { "content-type": "application/json", ...cookie }, body: JSON.stringify(corpo) })
}

beforeEach(() => {
  process.env.CRON_SECRET = "segredo-de-teste-123"
  process.env.EMAIL_DOMAIN = "mail.agencia.com.br"
  process.env.EMAIL_FROM_NAME = "GA"
  enviar.mockClear()
  fake = criarFakeDb({
    usuarios: [{ id: U.gestor, nome: "Guilherme", status: "ativo" }, { id: U.visitante, nome: "Vis", status: "ativo" }, { id: U.inativo, nome: "Ex", status: "inativo" }],
    email_threads: [], email_messages: [], leads: [],
  })
})
const ok = { para: "cliente@empresa.com", assunto: "Proposta", texto: "Olá!" }

describe("POST /api/email/send", () => {
  it("sem sessão: 401 e nada é enviado", async () => {
    expect((await POST(como(null, ok))).status).toBe(401)
    expect(enviar).not.toHaveBeenCalled()
  })
  it("perfil somente leitura: 403", async () => {
    expect((await POST(como("visitante", ok))).status).toBe(403)
    expect(enviar).not.toHaveBeenCalled()
  })
  it("usuário inativo: 401", async () => {
    expect((await POST(como("inativo", ok))).status).toBe(401)
    expect(enviar).not.toHaveBeenCalled()
  })
  it("corpo inválido: 400", async () => {
    expect((await POST(como("gestor", { texto: "" }))).status).toBe(400)
    expect((await POST(como("gestor", { ...ok, threadId: "nao-e-uuid" }))).status).toBe(400)
  })
  it("gestor envia: 200, nome do autor vem do banco (não do cookie)", async () => {
    const r = await POST(como("gestor", ok))
    expect(r.status).toBe(200)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(fake.tabelas.email_messages[0]).toMatchObject({ sent_by: U.gestor, sent_by_name: "Guilherme", status: "sent" })
  })
  it("recusa de origem diferente (CSRF): 403", async () => {
    const r = new Request("https://crm.test/api/email/send", { method: "POST", headers: { "content-type": "application/json", origin: "https://malicioso.test", cookie: `${COOKIE_SESSAO}=${assinarSessao({ id: U.gestor, role: "gestor" })}` }, body: JSON.stringify(ok) })
    expect((await POST(r)).status).toBe(403)
    expect(enviar).not.toHaveBeenCalled()
  })
})

describe("PATCH /api/email/threads/[id]", () => {
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
  it("sem sessão: 401; id inválido: 400; nada para alterar: 400", async () => {
    expect((await PATCH(como(null, { lido: true }, `/api/email/threads/${UUID(5)}`, "PATCH"), ctx(UUID(5)))).status).toBe(401)
    expect((await PATCH(como("gestor", { lido: true }, "/x", "PATCH"), ctx("xx"))).status).toBe(400)
    expect((await PATCH(como("gestor", {}, "/x", "PATCH"), ctx(UUID(5)))).status).toBe(400)
  })
  it("marca como lida e arquiva", async () => {
    fake.tabelas.email_threads.push({ id: UUID(5), unread_count: 4, status: "open" })
    expect((await PATCH(como("gestor", { lido: true, status: "archived" }, "/x", "PATCH"), ctx(UUID(5)))).status).toBe(200)
    expect(fake.tabelas.email_threads[0]).toMatchObject({ unread_count: 0, status: "archived" })
  })
  it("conversa inexistente: 404", async () => {
    expect((await PATCH(como("gestor", { lido: true }, "/x", "PATCH"), ctx(UUID(77)))).status).toBe(404)
  })
})
