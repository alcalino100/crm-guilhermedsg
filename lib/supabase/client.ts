"use client"

// Client único do Supabase para o navegador.
// O navegador usa a chave pública + um JWT do CRM (emitido por /api/auth/supabase-token) para o RLS reconhecer o usuário.
import { createClient } from "@supabase/supabase-js"
import { SUPABASE_URL, SUPABASE_KEY } from "./config"
import type { Database } from "./database.types"

const MARGEM_SEG = 300
let cache: { token: string; exp: number } | null = null
let emAndamento: Promise<string | null> | null = null

async function obterToken(): Promise<string | null> {
  if (typeof window === "undefined") return null
  const agora = Math.floor(Date.now() / 1000)
  if (cache && cache.exp - MARGEM_SEG > agora) return cache.token
  if (!emAndamento) {
    emAndamento = fetch("/api/auth/supabase-token", { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) {
          cache = null
          return null
        }
        const j = (await r.json()) as { token?: string; exp?: number }
        if (!j.token || !j.exp) return null
        cache = { token: j.token, exp: j.exp }
        return j.token
      })
      .catch(() => null)
      .finally(() => {
        emAndamento = null
      })
  }
  return emAndamento
}

/** Descarta o token em memória (chamar no logout). */
export function limparTokenSupabase() {
  cache = null
}

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_KEY, { accessToken: obterToken })
