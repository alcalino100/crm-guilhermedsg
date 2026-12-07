/** Mensagens "picadas": a IA responde em várias mensagens curtas (como uma pessoa no WhatsApp), não num bloco único. */

/** Quebra a resposta nos parágrafos (linha em branco). Junta o excedente na última parte para respeitar o máximo. */
export function dividirEmMensagens(texto: string, max = 4): string[] {
  const partes = String(texto ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (partes.length <= max) return partes
  const cabeca = partes.slice(0, max - 1)
  return [...cabeca, partes.slice(max - 1).join("\n\n")]
}

/** Tempo "digitando" proporcional ao tamanho (≈ 45 ms por caractere), entre 0,8 s e 4 s. */
export function tempoDigitandoMs(texto: string): number {
  return Math.min(4000, Math.max(800, Math.round(String(texto ?? "").length * 45)))
}
