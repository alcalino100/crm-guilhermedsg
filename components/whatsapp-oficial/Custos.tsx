"use client"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Info } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle, Input, Label, Select } from "@/components/ui/primitives"
import { brl, CATEGORIAS, contar, custoTotal, projetarMes, ROTULO_CATEGORIA, TARIFAS_PADRAO, type CategoriaCobranca, type Tarifas } from "@/lib/whatsapp-oficial/custos"
import { chamar } from "./use-oficial"

type Msg = { dia: string; categoria_cobranca: string | null; cobravel: boolean | null; status_entrega: string | null }
type Dados = { mes: string; diasNoMes: number; recebidas: number; mensagens: Msg[] }
const CHAVE = "wa-oficial-tarifas"
const COR: Record<CategoriaCobranca, string> = { marketing: "bg-rose-500", utility: "bg-sky-500", authentication: "bg-violet-500", service: "bg-emerald-500" }

const mesAtual = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7)
function meses() {
  const base = new Date(Date.now() - 3 * 3600_000)
  return Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1)); return d.toISOString().slice(0, 7) })
}

/** Resumo de mensagens e custo aproximado (regras de cobrança da Meta por categoria). */
export function Custos() {
  const [mes, setMes] = useState(mesAtual())
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState("")
  const [tarifas, setTarifas] = useState<Tarifas>(TARIFAS_PADRAO)
  const [sim, setSim] = useState({ marketing: 0, utility: 0, authentication: 0 })

  useEffect(() => { try { const s = localStorage.getItem(CHAVE); if (s) setTarifas({ ...TARIFAS_PADRAO, ...JSON.parse(s) }) } catch { /* sem storage */ } }, [])
  const mudarTarifa = (k: CategoriaCobranca, v: string) => {
    const n = { ...tarifas, [k]: Math.max(0, Number(v.replace(",", ".")) || 0) }
    setTarifas(n)
    try { localStorage.setItem(CHAVE, JSON.stringify(n)) } catch { /* ignora */ }
  }
  const carregar = useCallback(async () => {
    setDados(null); setErro("")
    const j = await chamar(`/api/whatsapp/oficial/custos?mes=${mes}`, "GET")
    if (!j.ok) setErro(j.erro ?? "Não foi possível carregar."); else setDados(j as unknown as Dados)
  }, [mes])
  useEffect(() => { void carregar() }, [carregar])

  const calc = useMemo(() => {
    if (!dados) return null
    const c = contar(dados.mensagens)
    const { porCategoria, total } = custoTotal(c, tarifas)
    const porDia = new Map<string, number>()
    for (const m of dados.mensagens) porDia.set(m.dia, (porDia.get(m.dia) ?? 0) + 1)
    const diaHoje = mes === mesAtual() ? Number(new Date(Date.now() - 3 * 3600_000).toISOString().slice(8, 10)) : dados.diasNoMes
    const dias = Array.from({ length: dados.diasNoMes }, (_, i) => { const d = `${mes}-${String(i + 1).padStart(2, "0")}`; return { d, n: porDia.get(d) ?? 0 } })
    return { c, porCategoria, total, dias, max: Math.max(1, ...dias.map((x) => x.n)), projecao: projetarMes(total, diaHoje, dados.diasNoMes), enviadas: dados.mensagens.length }
  }, [dados, tarifas, mes])

  const simulado = sim.marketing * tarifas.marketing + sim.utility * tarifas.utility + sim.authentication * tarifas.authentication

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Mensagens e custos</h2>
          <p className="text-xs text-muted-foreground">Estimativa pelas regras de cobrança da Meta. A fatura oficial fica no WhatsApp Manager › Cobrança.</p>
        </div>
        <Select aria-label="Mês" value={mes} onChange={(e) => setMes(e.target.value)} className="w-40">
          {meses().map((m) => <option key={m} value={m}>{new Date(`${m}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</option>)}
        </Select>
      </div>

      {erro && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{erro}</p>}
      {!dados && !erro && <p className="py-8 text-center text-muted-foreground">Carregando…</p>}

      {dados && calc && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Custo estimado no mês</p><p className="text-2xl font-semibold">{brl(calc.total)}</p></CardContent></Card>
            <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Projeção até o fim do mês</p><p className="text-2xl font-semibold">{brl(calc.projecao)}</p></CardContent></Card>
            <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Mensagens enviadas</p><p className="text-2xl font-semibold">{calc.enviadas}</p><p className="text-xs text-muted-foreground">{dados.recebidas} recebidas</p></CardContent></Card>
            <Card><CardContent className="pt-4"><p className="text-xs text-muted-foreground">Mensagens cobradas</p><p className="text-2xl font-semibold">{CATEGORIAS.reduce((s, k) => s + calc.c[k].cobradas, 0)}</p><p className="text-xs text-muted-foreground">entregues e fora da janela grátis</p></CardContent></Card>
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Por categoria</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3 font-medium">Categoria</th><th className="px-2 text-right font-medium">Enviadas</th><th className="px-2 text-right font-medium">Entregues</th><th className="px-2 text-right font-medium">Cobradas</th><th className="px-2 text-right font-medium">R$ / msg</th><th className="pl-2 text-right font-medium">Custo</th></tr></thead>
                <tbody>
                  {CATEGORIAS.map((k) => (
                    <tr key={k} className="border-t border-border">
                      <td className="py-2 pr-3"><span className={`mr-2 inline-block size-2.5 rounded-full ${COR[k]}`} aria-hidden />{ROTULO_CATEGORIA[k]}</td>
                      <td className="px-2 text-right tabular-nums">{calc.c[k].enviadas}</td>
                      <td className="px-2 text-right tabular-nums">{calc.c[k].entregues}</td>
                      <td className="px-2 text-right tabular-nums">{calc.c[k].cobradas}</td>
                      <td className="px-2 text-right">
                        {k === "service" ? <span className="text-muted-foreground">grátis</span> : <Input aria-label={`Tarifa ${ROTULO_CATEGORIA[k]}`} inputMode="decimal" className="ml-auto h-8 w-20 text-right" defaultValue={String(tarifas[k]).replace(".", ",")} onBlur={(e) => mudarTarifa(k, e.target.value)} />}
                      </td>
                      <td className="pl-2 text-right font-medium tabular-nums">{brl(calc.porCategoria[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 flex gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" />A Meta cobra por mensagem <b>entregue</b>. Respostas dentro da janela de 24h (inclusive as da IA) são grátis; modelos de utilidade dentro da janela também. Marketing e autenticação são sempre cobrados. As tarifas em R$ são estimativas editáveis e ficam salvas neste navegador.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Mensagens enviadas por dia</CardTitle></CardHeader>
            <CardContent>
              <div className="flex h-32 items-end gap-0.5" role="img" aria-label="Gráfico de mensagens enviadas por dia">
                {calc.dias.map((x) => <div key={x.d} title={`${x.d.slice(8)}/${x.d.slice(5, 7)}: ${x.n}`} className="min-w-0 flex-1 rounded-t bg-primary/70" style={{ height: `${Math.max(x.n ? 4 : 1, (x.n / calc.max) * 100)}%` }} />)}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-muted-foreground"><span>1</span><span>{calc.dias.length}</span></div>
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Simulador: quanto vai custar?</CardTitle></CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["marketing", "utility", "authentication"] as const).map((k) => (
              <div key={k}><Label htmlFor={`sim-${k}`}>{ROTULO_CATEGORIA[k]} (msgs/mês)</Label><Input id={`sim-${k}`} type="number" min={0} value={sim[k] || ""} onChange={(e) => setSim({ ...sim, [k]: Math.max(0, Number(e.target.value) || 0) })} placeholder="0" /></div>
            ))}
          </div>
          <p className="mt-3 text-sm">Custo estimado: <b>{brl(simulado)}</b> por mês <span className="text-muted-foreground">(mensagens de serviço e respostas da IA na janela de 24h não entram).</span></p>
        </CardContent>
      </Card>
    </div>
  )
}
