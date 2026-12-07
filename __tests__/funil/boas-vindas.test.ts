import { beforeEach, describe, expect, it, vi } from "vitest"

const enviar = vi.fn()
const registrar = vi.fn()
const updates: Array<{ tags: string[] }> = []
let leads: any[] = []
let mensagens: any[] = []

vi.mock("@/lib/whatsapp-oficial/client", () => ({ enviarModeloOficial: (...a: unknown[]) => enviar(...a) }))
vi.mock("@/lib/whatsapp-oficial/envio", () => ({ registrarEnvioOficial: (...a: unknown[]) => registrar(...a) }))
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/whatsapp/server", () => {
  const builder = (tabela: string) => {
    const q: any = { _upd: null }
    q.select = () => q
    q.contains = () => q
    q.lte = () => q
    q.gte = () => q
    q.order = () => q
    q.eq = () => q
    q.or = () => q
    q.update = (v: { tags: string[] }) => { q._upd = v; updates.push(v); return q }
    q.limit = () => q
    q.then = (res: (v: unknown) => unknown) => {
      if (q._upd) return Promise.resolve({ data: [{ id: "x" }], error: null }).then(res)
      if (tabela === "leads") return Promise.resolve({ data: leads, error: null }).then(res)
      if (tabela === "whatsapp_oficial_canais") return Promise.resolve({ data: [{ phone_number_id: "123", ativo: true, modo: "ia" }], error: null }).then(res)
      return Promise.resolve({ data: mensagens, error: null }).then(res)
    }
    return q
  }
  return { wsupabase: { from: builder } }
})

import { configBoasVindas, contextoDoFunil, empresaDasObservacoes, horarioComercial, primeiroNome, processarBoasVindas, temEstado } from "@/lib/funil/boas-vindas"

const cfg = { ...configBoasVindas({ FUNIL_BV_ATIVO: "true" } as any) }
// Quarta-feira, 12h em São Paulo (15h UTC)
const quartaMeioDia = new Date("2026-12-09T15:00:00Z")
const quartaMadrugada = new Date("2026-12-09T05:00:00Z")
const domingo = new Date("2026-12-13T15:00:00Z")

const lead = (extra: object = {}) => ({ id: "l1", nome: "Ana Souza", telefone: "18996647087", tags: ["funil-ga", "qualificado"], observacoes: "Empresa: Acme Ltda | Segmento: Clínica", criado_em: "2026-12-09T14:50:00Z", atualizado_em: "2026-12-09T14:50:00Z", ...extra })

beforeEach(() => {
  enviar.mockReset().mockResolvedValue({ ok: true, wamid: "wamid.1" })
  registrar.mockReset()
  updates.length = 0
  leads = []
  mensagens = []
})

describe("helpers", () => {
  it("extrai empresa, primeiro nome e estado", () => {
    expect(empresaDasObservacoes("Empresa: Acme Ltda | Segmento: X")).toBe("Acme Ltda")
    expect(empresaDasObservacoes(null)).toBe("sua empresa")
    expect(primeiroNome("  Ana Souza ")).toBe("Ana")
    expect(temEstado(["funil-ga", "bv:enviado"])).toBe(true)
    expect(temEstado(["funil-ga"])).toBe(false)
  })
  it("respeita o horário comercial (seg-sáb 08:30–19:30)", () => {
    expect(horarioComercial(cfg, quartaMeioDia)).toBe(true)
    expect(horarioComercial(cfg, quartaMadrugada)).toBe(false)
    expect(horarioComercial(cfg, domingo)).toBe(false)
  })
  it("contexto da IA só para leads do funil", () => {
    expect(contextoDoFunil({ tags: ["outra"], observacoes: "x" })).toBe("")
    expect(contextoDoFunil({ tags: ["funil-ga", "qualificado"], observacoes: "Empresa: Acme" })).toContain("Respostas do formulário: Empresa: Acme")
  })
})

describe("processarBoasVindas", () => {
  it("não faz nada quando desligado", async () => {
    const r = await processarBoasVindas(quartaMeioDia, { ...cfg, ativo: false })
    expect(r.desligado).toBe(true)
    expect(enviar).not.toHaveBeenCalled()
  })
  it("não envia fora do horário", async () => {
    leads = [lead()]
    const r = await processarBoasVindas(quartaMadrugada, cfg)
    expect(r.fora_do_horario).toBe(true)
    expect(enviar).not.toHaveBeenCalled()
  })
  it("envia o modelo com nome e empresa e marca bv:enviado", async () => {
    leads = [lead()]
    const r = await processarBoasVindas(quartaMeioDia, cfg)
    expect(r.enviados).toBe(1)
    expect(enviar).toHaveBeenCalledWith("123", "5518996647087", "boas_vindas_funil_ga", "pt_BR", ["Ana", "Acme Ltda"])
    expect(registrar).toHaveBeenCalledOnce()
    expect(updates.at(-1)!.tags).toContain("bv:enviado")
    expect(updates.at(-1)!.tags).not.toContain("bv:enviando")
  })
  it("pula quem já falou no WhatsApp", async () => {
    leads = [lead()]
    mensagens = [{ id: "m1" }]
    const r = await processarBoasVindas(quartaMeioDia, cfg)
    expect(r.pulados).toBe(1)
    expect(enviar).not.toHaveBeenCalled()
    expect(updates.at(-1)!.tags).toContain("bv:pulou")
  })
  it("ignora leads que já têm estado bv:*", async () => {
    leads = [lead({ tags: ["funil-ga", "qualificado", "bv:enviado"] })]
    const r = await processarBoasVindas(quartaMeioDia, cfg)
    expect(r.analisados).toBe(0)
    expect(enviar).not.toHaveBeenCalled()
  })
  it("marca bv:erro quando a Meta recusa o envio", async () => {
    leads = [lead()]
    enviar.mockResolvedValue({ ok: false, erro: "template não aprovado" })
    const r = await processarBoasVindas(quartaMeioDia, cfg)
    expect(r.erros).toBe(1)
    expect(updates.at(-1)!.tags).toContain("bv:erro")
  })
})
