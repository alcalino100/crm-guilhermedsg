import { describe, expect, it } from "vitest"
import { dividirEmMensagens, tempoDigitandoMs } from "@/lib/ai/mensagens-picadas"

describe("mensagens picadas", () => {
  it("divide por linha em branco", () => {
    expect(dividirEmMensagens("oiee, Guilherme aqui\n\nPrazer falar com você")).toEqual(["oiee, Guilherme aqui", "Prazer falar com você"])
  })
  it("mantém uma linha única como uma mensagem", () => {
    expect(dividirEmMensagens("oi\ntudo bem?")).toEqual(["oi\ntudo bem?"])
  })
  it("respeita o máximo juntando o excedente na última", () => {
    expect(dividirEmMensagens("a\n\nb\n\nc\n\nd\n\ne", 3)).toEqual(["a", "b", "c\n\nd\n\ne"])
  })
  it("ignora vazio", () => {
    expect(dividirEmMensagens("  \n\n ")).toEqual([])
  })
  it("tempo digitando fica entre 0,8 s e 4 s", () => {
    expect(tempoDigitandoMs("oi")).toBe(800)
    expect(tempoDigitandoMs("x".repeat(500))).toBe(4000)
  })
})
