import { describe, expect, it } from "vitest"
import { assuntoResposta, emailValido, escaparHtml, escaparLike, extrairEmail, extrairNome, htmlParaTexto, idsDaCadeia, montarReferences, nomeSeguroArquivo, normalizarAssunto, textoParaHtml, tokenDosEnderecos, trecho } from "@/lib/email/texto"

describe("endereços", () => {
  it("extrai e-mail e nome", () => {
    expect(extrairEmail('Ana Souza <ANA@Empresa.com>')).toBe("ana@empresa.com")
    expect(extrairEmail("ana@empresa.com")).toBe("ana@empresa.com")
    expect(extrairNome('"Ana Souza" <ana@empresa.com>')).toBe("Ana Souza")
    expect(extrairNome("ana@empresa.com")).toBe("")
  })
  it("valida e-mails", () => {
    expect(emailValido("a@b.co")).toBe(true)
    for (const ruim of ["", "a@b", "a b@c.com", "a@@c.com", "<a@b.com>", "a@b.com, c@d.com"]) expect(emailValido(ruim)).toBe(false)
  })
  it("acha o token da conversa no endereço de destino", () => {
    expect(tokenDosEnderecos(["Equipe <contato+abc123def456@mail.x.com.br>"])).toBe("abc123def456")
    expect(tokenDosEnderecos(["contato@mail.x.com.br", "outro@x.com"])).toBeNull()
  })
})

describe("assunto", () => {
  it("normaliza prefixos repetidos", () => {
    expect(normalizarAssunto("RES: Re: ENC:  Orçamento   Landing Page ")).toBe("orçamento landing page")
    expect(normalizarAssunto("Fwd: Fwd: x")).toBe("x")
  })
  it("não empilha Re:", () => {
    expect(assuntoResposta("Re: Re: Proposta")).toBe("Re: Proposta")
    expect(assuntoResposta("Proposta")).toBe("Re: Proposta")
  })
})

describe("cadeia de cabeçalhos", () => {
  it("lê ids de References/In-Reply-To", () => expect(idsDaCadeia("<A@x.com> <b@y.com>")).toEqual(["a@x.com", "b@y.com"]))
  it("monta References sem repetir e limitado", () => {
    expect(montarReferences(["a", "b"], "<c>")).toBe("<a> <b> <c>")
    expect(montarReferences(["a", "b"], "b")).toBe("<a> <b>")
    expect(montarReferences(["1", "2", "3", "4"], "5", 3)).toBe("<3> <4> <5>")
  })
})

describe("HTML seguro", () => {
  it("escapa tudo que o usuário digita (sem XSS)", () => {
    const html = textoParaHtml('<script>alert(1)</script>\n<img src=x onerror="a()"> & "oi"')
    expect(html).not.toContain("<script>")
    expect(html).not.toMatch(/<img/i)
    expect(html).toContain("&lt;script&gt;")
    expect(html).toContain("<br>")
    expect(escaparHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;")
  })
  it("gera texto simples de um e-mail só-HTML", () => {
    expect(htmlParaTexto("<style>p{}</style><p>Olá&nbsp;<b>mundo</b></p><p>fim</p>")).toBe("Olá mundo\nfim")
  })
})

describe("utilidades", () => {
  it("escapa ilike", () => expect(escaparLike("a_b%c\\d@x.com")).toBe("a\\_b\\%c\\\\d@x.com"))
  it("nome de arquivo seguro", () => {
    expect(nomeSeguroArquivo("../../etc/passwd")).not.toContain("/")
    expect(nomeSeguroArquivo("Proposta final (v2).pdf")).toBe("Proposta_final_v2_.pdf")
    expect(nomeSeguroArquivo("")).toBe("anexo")
  })
  it("corta o trecho", () => expect(trecho("a".repeat(300), 10)).toHaveLength(10))
})
