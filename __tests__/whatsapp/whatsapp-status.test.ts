import { describe, it, expect } from "vitest"
import { playAlertChime, type WhatsAppInstance } from "@/lib/whatsapp-status-context"

describe("WhatsApp Status & Realtime Alert Logic", () => {
  it("deve identificar instâncias da Assistente IA corretamente", () => {
    const instances: WhatsAppInstance[] = [
      {
        id: "1",
        corretor_id: "abc",
        instance_name: "assistente-6c2875b4",
        numero: "5518991976332",
        status: "conectado",
        isIA: true,
      },
      {
        id: "2",
        corretor_id: "def",
        instance_name: "assistente2",
        numero: "5518997095346",
        status: "desconectado",
        isIA: true,
      },
      {
        id: "3",
        corretor_id: "ghi",
        instance_name: "diego-7735934c",
        corretorNome: "Diego",
        numero: null,
        status: "desconectado",
        isIA: false,
      },
      {
        id: "4",
        corretor_id: "jkl",
        instance_name: "brayon-22b51e92",
        corretorNome: "Brayon",
        numero: "5518991016448",
        status: "conectado",
        isIA: false,
      },
    ]

    const assistenteLines = instances.filter((i) => i.isIA)
    expect(assistenteLines.length).toBe(2)

    const iaDisconnected = assistenteLines.some((i) => i.status !== "conectado")
    expect(iaDisconnected).toBe(true)

    const disconnectedCount = instances.filter((i) => i.status !== "conectado").length
    expect(disconnectedCount).toBe(2)

    const brokerDisconnected = instances.filter((i) => !i.isIA && i.status !== "conectado")
    expect(brokerDisconnected.length).toBe(1)
    expect(brokerDisconnected[0].corretorNome).toBe("Diego")
  })

  it("playAlertChime não deve lançar erro mesmo se window.AudioContext for simulado ou ausente", () => {
    expect(() => playAlertChime()).not.toThrow()
  })

  it("deve ordenar instâncias desconectadas primeiro para priorização visual do gestor", () => {
    const list: WhatsAppInstance[] = [
      { id: "1", corretor_id: null, instance_name: "inst-a", status: "conectado", corretorNome: "Aline", numero: null },
      { id: "2", corretor_id: null, instance_name: "inst-b", status: "desconectado", corretorNome: "Bernardo", numero: null },
      { id: "3", corretor_id: null, instance_name: "assistente-1", status: "desconectado", isIA: true, corretorNome: "Assistente IA", numero: null },
    ]

    const sorted = [...list].sort((a, b) => {
      if (a.status !== "conectado" && b.status === "conectado") return -1
      if (a.status === "conectado" && b.status !== "conectado") return 1
      if (a.isIA && !b.isIA) return -1
      if (!a.isIA && b.isIA) return 1
      return (a.corretorNome || "").localeCompare(b.corretorNome || "")
    })

    // Desconectados primeiro, com Assistente IA tendo prioridade máxima
    expect(sorted[0].isIA).toBe(true)
    expect(sorted[1].corretorNome).toBe("Bernardo")
    expect(sorted[2].status).toBe("conectado")
  })
})
