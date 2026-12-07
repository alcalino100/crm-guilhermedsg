import { describe, expect, it, vi } from "vitest"
import { buildStageEvent, hashMetaValue } from "@/lib/meta/capi"
import { enviarEventoDeEtapa, eventoDaEtapa, telefoneComDdi } from "@/lib/meta/etapas"
import { tagsDoLead } from "@/lib/leads/captura"

const base = { lead_id: "l1", telefone: "5518996647087", nome: "Ana Souza", email: " Ana@Empresa.com " }

describe("eventoDaEtapa", () => {
  it("mapeia só as etapas que viram evento", () => {
    expect(eventoDaEtapa("visita agendada")).toBe("ReuniaoAgendada")
    expect(eventoDaEtapa("negociando")).toBe("Proposta")
    expect(eventoDaEtapa("novo")).toBeNull()
    expect(eventoDaEtapa("fechado")).toBeNull() // Purchase tem fluxo próprio
  })
})

describe("telefoneComDdi", () => {
  it("acrescenta 55 em número nacional e mantém o que já tem DDI", () => {
    expect(telefoneComDdi("(18) 99664-7087")).toBe("5518996647087")
    expect(telefoneComDdi("5518996647087")).toBe("5518996647087")
  })
})

describe("buildStageEvent", () => {
  it("envia e-mail com hash (em) normalizado", () => {
    const e = buildStageEvent("ReuniaoAgendada", base)
    expect(e.user_data.em).toEqual([hashMetaValue("ana@empresa.com")])
    expect(e.event_name).toBe("ReuniaoAgendada")
    expect(e.custom_data.value).toBeUndefined()
  })
  it("Proposta leva valor em BRL; ReuniaoAgendada não", () => {
    const p = buildStageEvent("Proposta", { ...base, valor: 4500 })
    expect(p.custom_data).toMatchObject({ currency: "BRL", value: 4500 })
  })
  it("usa o event_id informado (deduplicação com o pixel)", () => {
    expect(buildStageEvent("LeadQualificado", { ...base, event_id: "abc_q" }).event_id).toBe("abc_q")
  })
  it("sem e-mail, não manda em", () => {
    expect(buildStageEvent("Lead", { ...base, email: null }).user_data.em).toBeUndefined()
  })
})

describe("tagsDoLead", () => {
  it("sempre inclui site, sem repetir, e descarta tag com caractere estranho", () => {
    expect(tagsDoLead({})).toEqual(["site"])
    expect(tagsDoLead({ tags: ["Funil-GA", "qualificado", "site", "x y", "<b>"] })).toEqual(["site", "funil-ga", "qualificado"])
  })
})

describe("enviarEventoDeEtapa", () => {
  const dbCom = (lead: any, jaEnviado: any[]) => ({
    from: (t: string) => {
      const q: any = { select: () => q, eq: () => q, limit: () => Promise.resolve({ data: jaEnviado }), maybeSingle: () => Promise.resolve({ data: lead }) }
      return t === "leads" ? q : q
    },
  })
  it("etapa sem evento não faz nada", async () => {
    expect(await enviarEventoDeEtapa(dbCom({}, []), "l1", "novo")).toMatchObject({ ok: false, motivo: "etapa_sem_evento" })
  })
  it("lead inexistente", async () => {
    expect(await enviarEventoDeEtapa(dbCom(null, []), "l1", "visita agendada")).toMatchObject({ ok: false, motivo: "lead_nao_encontrado" })
  })
  it("já enviado não duplica", async () => {
    const r = await enviarEventoDeEtapa(dbCom({ id: "l1", telefone: "18996647087" }, [{ id: 1 }]), "l1", "visita agendada")
    expect(r).toMatchObject({ ok: true, duplicado: true, evento: "ReuniaoAgendada" })
  })
})
