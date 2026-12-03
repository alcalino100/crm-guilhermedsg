import { NextResponse } from "next/server"
import { wsupabase } from "@/lib/whatsapp/server"
import { exigirGestor, negarAcesso } from "@/lib/auth/sessao"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Mensagens enviadas pela API oficial no mês (ou intervalo) agrupadas por dia/categoria/status.
// O custo em R$ é calculado na tela com as tarifas configuráveis.
export async function GET(request: Request) {
  const auth = exigirGestor(request)
  if (!auth.ok) return negarAcesso(auth)
  const url = new URL(request.url)
  const mes = /^\d{4}-\d{2}$/.test(url.searchParams.get("mes") ?? "") ? url.searchParams.get("mes")! : new Date().toISOString().slice(0, 7)
  const [a, m] = mes.split("-").map(Number)
  const inicio = new Date(Date.UTC(a, m - 1, 1, 3)) // 00:00 em Brasília (UTC-3)
  const fim = new Date(Date.UTC(a, m, 1, 3))
  const linhas: { criado_em: string; categoria_cobranca: string | null; cobravel: boolean | null; status_entrega: string | null }[] = []
  for (let de = 0; de < 50000; de += 1000) {
    const { data, error } = await (wsupabase as unknown as { from: (t: string) => any })
      .from("whatsapp_mensagens")
      .select("criado_em, categoria_cobranca, cobravel, status_entrega")
      .eq("canal", "oficial").eq("de_mim", true)
      .gte("criado_em", inicio.toISOString()).lt("criado_em", fim.toISOString())
      .order("criado_em").range(de, de + 999)
    if (error) return NextResponse.json({ ok: false, erro: error.message }, { status: 500 })
    linhas.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  const recebidas = await (wsupabase as unknown as { from: (t: string) => any })
    .from("whatsapp_mensagens").select("id", { count: "exact", head: true })
    .eq("canal", "oficial").eq("de_mim", false).gte("criado_em", inicio.toISOString()).lt("criado_em", fim.toISOString())
  const dia = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString().slice(0, 10)
  return NextResponse.json({
    ok: true, mes, diasNoMes: new Date(a, m, 0).getDate(),
    recebidas: recebidas.count ?? 0,
    mensagens: linhas.map((l) => ({ dia: dia(l.criado_em), categoria_cobranca: l.categoria_cobranca, cobravel: l.cobravel, status_entrega: l.status_entrega })),
  })
}
