// Banco falso em memória, só com o que o módulo de e-mail usa (select/insert/update/eq/in/ilike/gte/not/order/limit).
type Linha = Record<string, any>
export type Tabelas = Record<string, Linha[]>

const DEFAULTS: Record<string, () => Linha> = {
  email_threads: () => ({ token: Math.random().toString(36).slice(2, 14).padEnd(12, "0"), lead_id: null, unread_count: 0, status: "open", last_message_at: new Date().toISOString(), contact_name: null }),
  email_messages: () => ({ attachments: [], status: "received", created_at: new Date().toISOString(), message_id: null, refs: null, in_reply_to: null }),
}
const desescapar = (p: string) => p.replace(/\\([\\%_])/g, "$1")

export function criarFakeDb(tabelas: Tabelas) {
  const uploads: { path: string; conteudo: Buffer }[] = []
  function from(nome: string) {
    const rows = (tabelas[nome] ??= [])
    const filtros: ((r: Linha) => boolean)[] = []
    let op: "select" | "insert" | "update" = "select"
    let valor: Linha = {}
    let ordem: { col: string; asc: boolean } | null = null
    let limite: number | null = null
    let inserida: Linha | null = null

    const achar = () => {
      let r = rows.filter((x) => filtros.every((f) => f(x)))
      if (ordem) { const o = ordem; r = [...r].sort((a, b) => (a[o.col] > b[o.col] ? 1 : a[o.col] < b[o.col] ? -1 : 0) * (o.asc ? 1 : -1)) }
      return limite == null ? r : r.slice(0, limite)
    }
    const rodar = (): { data: any; error: any } => {
      if (op === "insert") {
        if (!inserida) {
          if (nome === "email_messages" && valor.resend_email_id && rows.some((x) => x.resend_email_id === valor.resend_email_id)) return { data: null, error: { code: "23505", message: "duplicate key" } }
          inserida = { id: crypto.randomUUID(), ...(DEFAULTS[nome]?.() ?? {}), ...valor }
          rows.push(inserida)
        }
        return { data: inserida, error: null }
      }
      if (op === "update") { const alvo = achar(); alvo.forEach((r) => Object.assign(r, valor)); return { data: alvo[0] ?? null, error: null } }
      return { data: achar(), error: null }
    }
    const q: any = {
      select: () => q,
      insert: (v: Linha) => { op = "insert"; valor = v; return q },
      update: (v: Linha) => { op = "update"; valor = v; return q },
      eq: (c: string, v: unknown) => { filtros.push((r) => r[c] === v); return q },
      in: (c: string, v: unknown[]) => { filtros.push((r) => v.includes(r[c])); return q },
      gte: (c: string, v: string) => { filtros.push((r) => String(r[c]) >= v); return q },
      ilike: (c: string, p: string) => { filtros.push((r) => String(r[c] ?? "").toLowerCase() === desescapar(p).toLowerCase()); return q },
      or: (expr: string) => {
        const valor = (r: Linha, col: string) => (col === "telefone_normalizado" ? String(r.telefone ?? "").replace(/\D/g, "") : String(r[col] ?? ""))
        const partes = expr.split(",").map((x) => x.match(/^(\w+)\.(ilike|eq)\.(.*)$/)).filter(Boolean) as RegExpMatchArray[]
        filtros.push((r) => partes.some(([, col, op2, v]) => (op2 === "eq" ? valor(r, col) === v : valor(r, col).toLowerCase().includes(v.replace(/^%|%$/g, "").toLowerCase()))))
        return q
      },
      not: (c: string) => { filtros.push((r) => r[c] != null); return q },
      order: (c: string, o?: { ascending?: boolean }) => { ordem = { col: c, asc: o?.ascending !== false }; return q },
      limit: (n: number) => { limite = n; return q },
      maybeSingle: async () => { const r = rodar(); return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error } },
      single: async () => { const r = rodar(); return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error } },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(rodar()).then(res, rej),
    }
    return q
  }
  const storage = { from: () => ({ upload: async (path: string, conteudo: Buffer) => { uploads.push({ path, conteudo }); return { error: null } }, createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://storage.test/${path}?token=x` }, error: null }) }) }
  return { db: { from, storage }, tabelas, uploads }
}
