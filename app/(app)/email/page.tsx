"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Archive, Link2, Loader2, Mail, Paperclip, PenSquare, Search, Send, UserPlus } from "lucide-react"
import { supabase } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Input, Label, Textarea } from "@/components/ui/primitives"

type Conversa = {
  id: string; lead_id: string | null; contact_email: string; contact_name: string | null; subject: string
  status: "open" | "closed" | "archived"; last_message_at: string; last_snippet: string | null; last_direction: "inbound" | "outbound" | null; unread_count: number
}
type Anexo = { id: string; filename: string; content_type: string; size: number; path?: string; inline?: boolean; erro?: string }
type Mensagem = {
  id: string; direction: "inbound" | "outbound"; from_email: string; from_name: string | null; to_emails: string[]; subject: string
  text_body: string | null; html_body: string | null; status: string; error: string | null; sent_by_name: string | null; attachments: Anexo[]; created_at: string
}

const STATUS_ENVIO: Record<string, string> = { sending: "Enviando…", sent: "Enviado", delivered: "Entregue", bounced: "Devolvido", complained: "Marcado como spam", failed: "Falhou" }
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data: cid:; style-src 'unsafe-inline'"><base target="_blank">`

async function chamar(url: string, metodo: string, corpo?: unknown): Promise<{ ok: boolean; error?: string; [k: string]: unknown }> {
  try {
    const r = await fetch(url, { method: metodo, headers: { "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined })
    return await r.json()
  } catch { return { ok: false, error: "Sem conexão com o servidor." } }
}

export default function EmailPage() {
  const [conversas, setConversas] = useState<Conversa[]>([])
  const [carregou, setCarregou] = useState(false)
  const [selId, setSelId] = useState<string | null>(null)
  const [msgs, setMsgs] = useState<Mensagem[]>([])
  const [busca, setBusca] = useState("")
  const [soNaoLidas, setSoNaoLidas] = useState(false)
  const [novo, setNovo] = useState(false)
  const [para, setPara] = useState(""); const [assunto, setAssunto] = useState(""); const [texto, setTexto] = useState("")
  const [enviando, setEnviando] = useState(false); const [erro, setErro] = useState("")
  const [verHtml, setVerHtml] = useState<Record<string, boolean>>({})
  const fim = useRef<HTMLDivElement>(null)

  const carregarConversas = useCallback(async () => {
    const { data } = await supabase.from("email_threads" as never).select("*").order("last_message_at", { ascending: false }).limit(200)
    setConversas((data as unknown as Conversa[]) ?? []); setCarregou(true)
  }, [])
  const carregarMsgs = useCallback(async (id: string) => {
    const { data } = await supabase.from("email_messages" as never).select("*").eq("thread_id", id).order("created_at", { ascending: true })
    setMsgs((data as unknown as Mensagem[]) ?? [])
  }, [])

  useEffect(() => { void carregarConversas() }, [carregarConversas])
  useEffect(() => {
    const canal = supabase.channel("email-crm")
      .on("postgres_changes", { event: "*", schema: "public", table: "email_threads" }, () => void carregarConversas())
      .on("postgres_changes", { event: "*", schema: "public", table: "email_messages" }, () => { void carregarConversas(); setSelId((id) => { if (id) void carregarMsgs(id); return id }) })
      .subscribe()
    return () => { void supabase.removeChannel(canal) }
  }, [carregarConversas, carregarMsgs])
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }) }, [msgs.length, selId])

  const sel = conversas.find((c) => c.id === selId) ?? null
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return conversas.filter((c) => c.status !== "archived" && (!soNaoLidas || c.unread_count > 0) &&
      (!q || `${c.contact_name ?? ""} ${c.contact_email} ${c.subject} ${c.last_snippet ?? ""}`.toLowerCase().includes(q)))
  }, [conversas, busca, soNaoLidas])
  const naoLidas = conversas.filter((c) => c.status !== "archived" && c.unread_count > 0).length

  async function abrir(c: Conversa) {
    setNovo(false); setSelId(c.id); setErro(""); setTexto(""); setMsgs([])
    await carregarMsgs(c.id)
    if (c.unread_count > 0) { await chamar(`/api/email/threads/${c.id}`, "PATCH", { lido: true }); void carregarConversas() }
  }
  async function enviar(e: React.FormEvent) {
    e.preventDefault(); setErro(""); setEnviando(true)
    const r = novo ? await chamar("/api/email/send", "POST", { para, assunto, texto }) : await chamar("/api/email/send", "POST", { threadId: sel?.id, texto })
    setEnviando(false)
    if (!r.ok) { setErro(String(r.error ?? "Não foi possível enviar.")); return }
    setTexto("")
    if (novo) { setNovo(false); setPara(""); setAssunto(""); await carregarConversas(); setSelId(String(r.threadId)); await carregarMsgs(String(r.threadId)) }
    else if (sel) await carregarMsgs(sel.id)
  }
  async function criarLead() {
    if (!sel) return
    const r = await chamar(`/api/email/threads/${sel.id}/lead`, "POST")
    if (!r.ok) setErro(String(r.error ?? "Não foi possível criar o lead.")); else void carregarConversas()
  }
  async function arquivar() {
    if (!sel) return
    await chamar(`/api/email/threads/${sel.id}`, "PATCH", { status: "archived" }); setSelId(null); setMsgs([]); void carregarConversas()
  }

  return (
    <div className="flex min-h-[calc(100vh-10rem)] flex-col gap-4 p-4 lg:flex-row lg:p-6">
      <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-card lg:w-[360px]">
        <div className="flex items-center justify-between gap-2 border-b border-border p-3">
          <h1 className="flex items-center gap-2 text-base font-semibold"><Mail className="size-4" strokeWidth={1.5} /> E-mail{naoLidas > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">{naoLidas}</span>}</h1>
          <Button size="sm" onClick={() => { setNovo(true); setSelId(null); setErro("") }}><PenSquare className="mr-1.5 size-4" /> Novo</Button>
        </div>
        <div className="space-y-2 border-b border-border p-3">
          <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" strokeWidth={1.5} />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar e-mails" className="pl-9" aria-label="Buscar e-mails" /></div>
          <div className="flex gap-2 text-xs">
            {[["Todas", false], ["Não lidas", true]].map(([rot, v]) => (
              <button key={String(rot)} type="button" onClick={() => setSoNaoLidas(v as boolean)} aria-pressed={soNaoLidas === v}
                className={`rounded-full border px-3 py-1 ${soNaoLidas === v ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{String(rot)}</button>))}
          </div>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
          {!carregou && <li className="p-6 text-center text-sm text-muted-foreground"><Loader2 className="mx-auto size-4 animate-spin" /></li>}
          {carregou && lista.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Nenhuma conversa ainda.</li>}
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => void abrir(c)} className={`flex w-full flex-col gap-0.5 px-3 py-3 text-left transition-colors hover:bg-accent/50 ${selId === c.id ? "bg-accent" : ""}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className={`truncate text-sm ${c.unread_count ? "font-semibold" : "font-medium"}`}>{c.contact_name || c.contact_email}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{quando(c.last_message_at)}</span>
                </span>
                <span className={`truncate text-xs ${c.unread_count ? "text-foreground" : "text-muted-foreground"}`}>{c.subject || "(sem assunto)"}</span>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted-foreground">{c.last_direction === "outbound" ? "Você: " : ""}{c.last_snippet}</span>
                  {c.unread_count > 0 && <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">{c.unread_count}</span>}
                </span>
              </button>
            </li>))}
        </ul>
      </aside>

      <section className="flex min-h-[420px] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
        {novo ? (
          <form onSubmit={enviar} className="flex flex-1 flex-col gap-4 p-5">
            <h2 className="text-lg font-semibold">Novo e-mail</h2>
            <div className="grid gap-1.5"><Label htmlFor="em-para">Para</Label><Input id="em-para" type="email" required value={para} onChange={(e) => setPara(e.target.value)} placeholder="cliente@empresa.com" autoComplete="off" /></div>
            <div className="grid gap-1.5"><Label htmlFor="em-assunto">Assunto</Label><Input id="em-assunto" required value={assunto} onChange={(e) => setAssunto(e.target.value)} maxLength={500} /></div>
            <div className="grid flex-1 gap-1.5"><Label htmlFor="em-texto">Mensagem</Label><Textarea id="em-texto" required rows={10} value={texto} onChange={(e) => setTexto(e.target.value)} className="min-h-[200px] flex-1" /></div>
            {erro && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{erro}</p>}
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setNovo(false)}>Cancelar</Button>
              <Button type="submit" disabled={enviando}>{enviando ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Send className="mr-2 size-4" />} Enviar</Button></div>
          </form>
        ) : sel ? (
          <>
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
              <div className="min-w-0"><h2 className="truncate text-lg font-semibold">{sel.subject || "(sem assunto)"}</h2>
                <p className="truncate text-sm text-muted-foreground">{sel.contact_name ? `${sel.contact_name} · ` : ""}{sel.contact_email}</p></div>
              <div className="flex shrink-0 items-center gap-2">
                {sel.lead_id ? <span className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground"><Link2 className="size-3.5" /> Lead vinculado</span>
                  : <Button size="sm" variant="outline" onClick={() => void criarLead()}><UserPlus className="mr-1.5 size-4" /> Criar lead</Button>}
                <Button size="sm" variant="outline" onClick={() => void arquivar()}><Archive className="mr-1.5 size-4" /> Arquivar</Button>
              </div>
            </header>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              {msgs.map((m) => (
                <article key={m.id} className={`flex flex-col ${m.direction === "outbound" ? "items-end" : "items-start"}`}>
                  <div className={`w-full max-w-[85%] rounded-xl border p-3 ${m.direction === "outbound" ? "border-border bg-accent" : "border-border bg-background"}`}>
                    <p className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{m.direction === "outbound" ? `${m.sent_by_name ?? "Equipe"} → ${m.to_emails.join(", ")}` : `${m.from_name || m.from_email}`}</span>
                      <span>{quando(m.created_at)}{m.direction === "outbound" ? ` · ${STATUS_ENVIO[m.status] ?? m.status}` : ""}</span></p>
                    {verHtml[m.id] && m.html_body
                      ? <iframe title="E-mail original" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={CSP + m.html_body} className="h-96 w-full rounded-md border border-border bg-white" />
                      : <p className="whitespace-pre-wrap break-words text-sm">{m.text_body || "(sem texto)"}</p>}
                    {m.html_body && m.direction === "inbound" && <button type="button" onClick={() => setVerHtml((s) => ({ ...s, [m.id]: !s[m.id] }))} className="mt-2 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">{verHtml[m.id] ? "Ver texto simples" : "Ver original (HTML)"}</button>}
                    {m.error && <p className="mt-2 text-xs text-destructive">{m.error}</p>}
                    {m.attachments?.filter((a) => a.path).length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-2">{m.attachments.map((a, i) => a.path && (
                        <li key={a.id}><a href={`/api/email/anexos/${m.id}/${i}`} className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs hover:bg-accent"><Paperclip className="size-3.5" /> {a.filename} <span className="text-muted-foreground">({kb(a.size)})</span></a></li>))}</ul>)}
                  </div>
                </article>))}
              <div ref={fim} />
            </div>
            <form onSubmit={enviar} className="space-y-2 border-t border-border p-4">
              {erro && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{erro}</p>}
              <Textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} placeholder={`Responder para ${sel.contact_email}`} aria-label="Resposta" required />
              <div className="flex justify-end"><Button type="submit" disabled={enviando || !texto.trim()}>{enviando ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Send className="mr-2 size-4" />} Enviar resposta</Button></div>
            </form>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground"><Mail className="size-8" strokeWidth={1} /><p>Selecione uma conversa ou escreva um novo e-mail.</p></div>
        )}
      </section>
    </div>
  )
}
