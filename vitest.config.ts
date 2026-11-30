import { defineConfig } from "vitest/config"
import path from "path"

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    environment: "node",
    // O codigo nao tem mais banco padrao (antes caia no da Colucci): os testes usam valores falsos e nunca tocam a rede.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "teste-anon-key",
    },
    include: ["__tests__/**/*.test.{ts,tsx}"],
    exclude: ["__tests__/**/*.int.test.ts", "node_modules/**"],
  },
})
