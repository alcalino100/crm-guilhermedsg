// Funções puras do módulo de e-mail: endereços, assunto, cabeçalhos de threading e escape de HTML.

const PREFIXO_ASSUNTO = /^\s*((re|res|rv|fw|fwd|enc)\s*(\[\d+\])?\s*:\s*)+/i

/** "Nome <a@b.com>" → "a@b.com" (minúsculo). */
export function extrairEmail(s: string | null | undefined): string {
  const t = String(s ?? "").trim()
  const m = t.match(/<([^<>\s]+@[^<>\s]+)>/)
  return (m ? m[1] : t.replace(/^["']|["']$/g, "")).trim().toLowerCase()
}

/** "Nome <a@b.com>" → "Nome" (vazio se não houver nome). */
export function extrairNome(s: string | null | undefined): string {
  const m = String(s ?? "").match(/^\s*"?([^"<]*?)"?\s*<[^>]+>\s*$/)
  return m ? m[1].trim() : ""
}

export function emailValido(s: string | null | undefined): boolean {
  const t = String(s ?? "").trim()
  return t.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(t)
}

/** Chave estável do assunto: sem "Re:/Fwd:" repetidos, minúsculo, espaços normalizados. */
export function normalizarAssunto(s: string | null | undefined): string {
  return String(s ?? "").replace(PREFIXO_ASSUNTO, "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 200)
}

/** Assunto de resposta, sem empilhar "Re: Re:". */
export function assuntoResposta(s: string | null | undefined): string {
  const base = String(s ?? "").replace(PREFIXO_ASSUNTO, "").trim()
  return base ? `Re: ${base}` : "Re:"
}

/** Message-ID sem <> e em minúsculo (a comparação de cadeia é sem diferença de caixa). */
export function limparMessageId(s: string | null | undefined): string {
  return String(s ?? "").trim().replace(/^<|>$/g, "").toLowerCase()
}

/** Lê os IDs de um cabeçalho In-Reply-To/References: "<a> <b>" → ["a","b"]. */
export function idsDaCadeia(h: string | null | undefined): string[] {
  return (String(h ?? "").match(/<[^<>\s]+>/g) ?? []).map(limparMessageId)
}

/** References da resposta: cadeia anterior + o e-mail respondido, sem repetir, no máximo `max` ids. */
export function montarReferences(anteriores: string[], ultimo: string, max = 10): string {
  const ids: string[] = []
  for (const id of [...anteriores, ultimo].map(limparMessageId)) if (id && !ids.includes(id)) ids.push(id)
  return ids.slice(-max).map((i) => `<${i}>`).join(" ")
}

export function escaparHtml(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
}

/** Texto digitado no CRM → HTML seguro (tudo escapado; só quebras de linha viram <br>). */
export function textoParaHtml(texto: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111">${escaparHtml(texto).replace(/\r?\n/g, "<br>")}</div>`
}

/** Remove tags e entidades básicas para gerar um texto simples de um e-mail só-HTML. */
export function htmlParaTexto(html: string | null | undefined): string {
  return String(html ?? "")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
}

export function trecho(s: string | null | undefined, n = 140): string {
  const t = String(s ?? "").replace(/\s+/g, " ").trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** Escapa %, _ e \ para usar um e-mail em ilike como comparação exata sem diferença de caixa. */
export function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** Procura o token da conversa em endereços do tipo contato+<token>@dominio. */
export function tokenDosEnderecos(enderecos: string[]): string | null {
  for (const e of enderecos) {
    const m = extrairEmail(e).match(/\+([a-z0-9]{12})@/)
    if (m) return m[1]
  }
  return null
}

export function nomeSeguroArquivo(nome: string | null | undefined): string {
  return String(nome || "anexo").replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "anexo"
}
