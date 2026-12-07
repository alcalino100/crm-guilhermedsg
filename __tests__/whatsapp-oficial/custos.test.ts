import { describe, expect, it } from "vitest"
import { contar, custoTotal, normalizarCategoria, projetarMes, TARIFAS_PADRAO } from "@/lib/whatsapp-oficial/custos"

describe("custos da API oficial", () => {
  it("texto livre sem categoria é serviço (grátis)", () => {
    expect(normalizarCategoria(null)).toBe("service")
    expect(normalizarCategoria("referral_conversion")).toBe("service")
  })
  it("cobra só entregues não-serviço e cobráveis", () => {
    const c = contar([
      { categoria_cobranca: "marketing", cobravel: true, status_entrega: "delivered" },
      { categoria_cobranca: "marketing", cobravel: true, status_entrega: "failed" },
      { categoria_cobranca: "utility", cobravel: false, status_entrega: "read" },
      { categoria_cobranca: "utility", cobravel: true, status_entrega: "read" },
      { categoria_cobranca: null, cobravel: null, status_entrega: "read" },
    ])
    expect(c.marketing).toEqual({ enviadas: 2, entregues: 1, cobradas: 1 })
    expect(c.utility.cobradas).toBe(1)
    expect(c.service.cobradas).toBe(0)
    const { total } = custoTotal(c, TARIFAS_PADRAO)
    expect(total).toBeCloseTo(0.35 + 0.045)
  })
  it("projeta o mês pelo ritmo", () => {
    expect(projetarMes(10, 10, 30)).toBe(30)
    expect(projetarMes(5, 0, 30)).toBe(0)
  })
})
