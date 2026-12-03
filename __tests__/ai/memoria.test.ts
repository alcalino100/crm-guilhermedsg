import { describe, expect, it } from "vitest"
import { interpretarMemoria, memoriaParaPrompt, mesclarMemoria } from "@/lib/ai/memoria"

describe("memória consultiva", () => {
  it("mescla sem apagar o que já se sabe", () => {
    const m = mesclarMemoria({ nicho: "clínica", orcamento: "R$ 1.000" }, { nicho: "", momento: "quer começar já", objecoes: ["preço"] })
    expect(m).toEqual({ nicho: "clínica", orcamento: "R$ 1.000", momento: "quer começar já", objecoes: ["preço"] })
  })
  it("valor novo preenchido substitui o antigo", () => {
    expect(mesclarMemoria({ orcamento: "R$ 500" }, { orcamento: "R$ 2.000" }).orcamento).toBe("R$ 2.000")
  })
  it("interpreta JSON com cerca de código", () => {
    expect(interpretarMemoria('```json\n{"nicho":"restaurante","objecoes":["prazo"]}\n```')).toEqual({ nicho: "restaurante", objecoes: ["prazo"] })
  })
  it("texto sem JSON vira memória vazia", () => {
    expect(interpretarMemoria("não sei")).toEqual({})
  })
  it("prompt vazio quando não há fatos", () => {
    expect(memoriaParaPrompt({})).toBe("")
    expect(memoriaParaPrompt({ nicho: "pet shop" })).toContain("Nicho/negócio: pet shop")
  })
})
