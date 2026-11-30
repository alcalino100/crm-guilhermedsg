import { escaparLike, extrairEmail, extrairNome, htmlParaTexto, idsDaCadeia, limparMessageId, nomeSeguroArquivo, normalizarAssunto, tokenDosEnderecos, trecho } from "./texto"

// Cliente mínimo do Supabase (servidor). Tipado solto de propósito: as tabelas de e-mail não estão em database.types.ts.
export type Db = { from: (t: string) => any; storage?: any }
type ResendRecebimento = {
  emails: {
    receiving: {
      get: (id: string, opts?: { html_format?: "cid" | "data_uri" }) => Promise<{ data: any; error: { message: string } | null }>
      attachments: { list: (o: { emailId: string }) => Promise<{ data: { data: any[] } | null; error: { message: string } | null }> }
    }
  }
}

const JANELA_FALLBACK_DIAS = 60
const MAX_ANEXO_BYTES = 10 * 1024 * 1024
const MAX_HTML = 1_500_000

const cabecalho = (h: Record<string, string> | null | undefined, nome: string): string => {
  if (!h) return ""
  const k = Object.keys(h).find((x) => x.toLowerCase() === nome)
  return k ? String(h[k]) : ""
}

/** Acha a conversa: 1) token no endereço de destino; 2) cabeçalhos In-Reply-To/References; 3) mesmo contato + mesmo assunto; senão null. */
export async function resolverConversa(db: Db, p: { enderecos: string[]; cadeia: string[]; contato: string; chaveAssunto: string }): Promise<{ id: string; lead_id: string | null } | null> {
  const token = tokenDosEnderecos(p.enderecos)
  if (token) {
    const { data } = await db.from("email_threads").select("id, lead_id").eq("token", token).maybeSingle()
    if (data) return data
  }
  if (p.cadeia.length) {
    const { data: msgs } = await db.from("email_messages").select("thread_id").in("message_id", p.cadeia).limit(1)
    const tid = msgs?.[0]?.thread_id
    if (tid) {
      const { data } = await db.from("email_threads").select("id, lead_id").eq("id", tid).maybeSingle()
      if (data) return data
    }
  }
  const desde = new Date(Date.now() - JANELA_FALLBACK_DIAS * 86_400_000).toISOString()
  const { data: achadas } = await db
    .from("email_threads").select("id, lead_id")
    .eq("contact_email", p.contato).eq("subject_key", p.chaveAssunto).gte("last_message_at", desde)
    .order("last_message_at", { ascending: false }).limit(1)
  return achadas?.[0] ?? null
}

/** Lead com o mesmo e-mail (sem diferença de caixa), se existir. */
export async function leadPorEmail(db: Db, email: string): Promise<string | null> {
  if (!email) return null
  const { data } = await db.from("leads").select("id").ilike("email", escaparLike(email)).limit(1)
  return data?.[0]?.id ?? null
}

async function criarConversa(db: Db, p: { contato: string; nome: string; assunto: string; chaveAssunto: string }): Promise<{ id: string; lead_id: string | null }> {
  const lead = await leadPorEmail(db, p.contato)
  const { data, error } = await db
    .from("email_threads")
    .insert({ contact_email: p.contato, contact_name: p.nome || null, subject: p.assunto, subject_key: p.chaveAssunto, lead_id: lead })
    .select("id, lead_id").single()
  if (error || !data) throw new Error(`Banco: ${error?.message ?? "não criou a conversa"}`)
  return data as { id: string; lead_id: string | null }
}

async function guardarAnexos(db: Db, resend: ResendRecebimento, emailId: string, threadId: string, msgId: string, meta: any[]): Promise<any[]> {
  if (!meta.length || !db.storage) return []
  const lista = await resend.emails.receiving.attachments.list({ emailId })
  const itens = lista.data?.data ?? []
  const salvos: any[] = []
  for (const a of itens) {
    const base = { id: a.id, filename: a.filename ?? "anexo", content_type: a.content_type, size: a.size ?? 0, inline: a.content_disposition === "inline" }
    try {
      if ((a.size ?? 0) > MAX_ANEXO_BYTES) { salvos.push({ ...base, erro: "Arquivo grande demais para guardar." }); continue }
      const r = await fetch(a.download_url)
      if (!r.ok) throw new Error(`download ${r.status}`)
      const buf = Buffer.from(await r.arrayBuffer())
      const path = `${threadId}/${msgId}/${a.id}-${nomeSeguroArquivo(a.filename)}`
      const up = await db.storage.from("email-anexos").upload(path, buf, { contentType: a.content_type, upsert: true })
      if (up?.error) throw new Error(up.error.message)
      salvos.push({ ...base, path })
    } catch (e) {
      salvos.push({ ...base, erro: e instanceof Error ? e.message : "falha ao guardar" })
    }
  }
  return salvos
}

export type ResultadoRecebimento = { ok: true; duplicado: boolean; threadId: string; mensagemId?: string }

/** Processa um e-mail recebido (evento email.received). Idempotente: o mesmo e-mail nunca entra duas vezes. */
export async function processarEmailRecebido(db: Db, resend: ResendRecebimento, emailId: string): Promise<ResultadoRecebimento> {
  const { data: ja } = await db.from("email_messages").select("id, thread_id").eq("resend_email_id", emailId).maybeSingle()
  if (ja) return { ok: true, duplicado: true, threadId: ja.thread_id, mensagemId: ja.id }

  const r = await resend.emails.receiving.get(emailId, { html_format: "cid" })
  if (r.error || !r.data) throw new Error(`Resend: ${r.error?.message ?? "e-mail recebido não encontrado"}`)
  const e = r.data

  const contato = extrairEmail(e.from)
  const nome = extrairNome(e.from)
  const assunto = String(e.subject ?? "").slice(0, 500)
  const chaveAssunto = normalizarAssunto(assunto)
  const messageId = limparMessageId(e.message_id) || limparMessageId(cabecalho(e.headers, "message-id"))
  const inReplyTo = limparMessageId(cabecalho(e.headers, "in-reply-to"))
  const refs = cabecalho(e.headers, "references")
  const cadeia = [...new Set([...idsDaCadeia(refs), ...(inReplyTo ? [inReplyTo] : [])])]
  const enderecos = [...(e.to ?? []), ...(e.cc ?? []), ...(e.received_for ?? [])]

  const achada = await resolverConversa(db, { enderecos, cadeia, contato, chaveAssunto })
  const conversa: { id: string; lead_id: string | null } = achada ?? (await criarConversa(db, { contato, nome, assunto, chaveAssunto }))

  const html = typeof e.html === "string" && e.html.length <= MAX_HTML ? e.html : null
  const texto = e.text ?? htmlParaTexto(e.html) ?? ""
  const { data: msg, error: errMsg } = await db
    .from("email_messages")
    .insert({
      thread_id: conversa.id, direction: "inbound", resend_email_id: emailId, message_id: messageId || null, in_reply_to: inReplyTo || null, refs: refs || null,
      from_email: contato, from_name: nome || null, to_emails: e.to ?? [], cc_emails: e.cc ?? [], subject: assunto,
      text_body: texto, html_body: html, status: "received", created_at: e.created_at ?? new Date().toISOString(),
    })
    .select("id").single()
  if (errMsg) {
    // webhook reenviado ao mesmo tempo: o índice único segura a duplicata
    if (errMsg.code === "23505") return { ok: true, duplicado: true, threadId: conversa.id }
    throw new Error(`Banco: ${errMsg.message}`)
  }

  if ((e.attachments ?? []).length) {
    try {
      const anexos = await guardarAnexos(db, resend, emailId, conversa.id, msg.id, e.attachments)
      if (anexos.length) await db.from("email_messages").update({ attachments: anexos }).eq("id", msg.id)
    } catch { /* anexos são best-effort: a mensagem já está salva */ }
  }

  const { data: t } = await db.from("email_threads").select("unread_count").eq("id", conversa.id).maybeSingle()
  await db.from("email_threads").update({
    last_message_at: e.created_at ?? new Date().toISOString(), last_snippet: trecho(texto), last_direction: "inbound",
    unread_count: (t?.unread_count ?? 0) + 1, status: "open",
  }).eq("id", conversa.id)

  return { ok: true, duplicado: false, threadId: conversa.id, mensagemId: msg.id }
}

const STATUS_DE_EVENTO: Record<string, "delivered" | "bounced" | "complained" | "failed"> = {
  "email.delivered": "delivered", "email.bounced": "bounced", "email.complained": "complained", "email.failed": "failed",
}

/** Atualiza o status de um e-mail enviado (entregue, devolvido, reclamação, falha). */
export async function atualizarStatusEnvio(db: Db, tipo: string, emailId: string, motivo?: string): Promise<boolean> {
  const status = STATUS_DE_EVENTO[tipo]
  if (!status || !emailId) return false
  const patch: Record<string, unknown> = { status }
  if (status !== "delivered") patch.error = motivo || (status === "bounced" ? "O servidor do destinatário recusou o e-mail." : status === "complained" ? "O destinatário marcou como spam." : "Falha no envio.")
  await db.from("email_messages").update(patch).eq("resend_email_id", emailId).eq("direction", "outbound")
  return true
}
