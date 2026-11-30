import crypto from "crypto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { emitirJwtSupabase } from "@/lib/auth/supabase-jwt"

const SEGREDO = "segredo-de-teste-com-mais-de-32-caracteres-xxxxx"

describe("emitirJwtSupabase", () => {
  const original = process.env.SUPABASE_JWT_SECRET
  beforeEach(() => {
    process.env.SUPABASE_JWT_SECRET = SEGREDO
  })
  afterEach(() => {
    if (original === undefined) delete process.env.SUPABASE_JWT_SECRET
    else process.env.SUPABASE_JWT_SECRET = original
  })

  it("não emite token sem o segredo configurado", () => {
    delete process.env.SUPABASE_JWT_SECRET
    expect(emitirJwtSupabase({ id: "u1", role: "gestor" })).toBeNull()
  })

  it("emite HS256 com as claims que o RLS exige e assinatura válida", () => {
    const agora = 1_800_000_000_000
    const r = emitirJwtSupabase({ id: "u1", role: "gestor_master" }, agora, 3600)!
    const [h, p, s] = r.token.split(".")
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "HS256", typ: "JWT" })
    const corpo = JSON.parse(Buffer.from(p, "base64url").toString())
    expect(corpo).toMatchObject({ aud: "authenticated", role: "authenticated", sub: "u1", crm_uid: "u1", crm_role: "gestor_master" })
    expect(corpo.exp).toBe(Math.floor(agora / 1000) + 3600)
    expect(r.exp).toBe(corpo.exp)
    const esperado = crypto.createHmac("sha256", SEGREDO).update(`${h}.${p}`).digest("base64url")
    expect(s).toBe(esperado)
  })

  it("assinatura muda com outro segredo (não dá para forjar sem o segredo)", () => {
    const a = emitirJwtSupabase({ id: "u1", role: "gestor" }, 1_800_000_000_000)!
    process.env.SUPABASE_JWT_SECRET = SEGREDO + "x"
    const b = emitirJwtSupabase({ id: "u1", role: "gestor" }, 1_800_000_000_000)!
    expect(a.token).not.toBe(b.token)
  })
})
