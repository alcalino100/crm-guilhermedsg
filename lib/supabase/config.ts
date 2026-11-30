// Conexão Supabase — por env para cada whitelabel ter seu banco.
// Sem valor padrão de propósito: se faltar variável, falha em vez de gravar no banco errado.
// Defina NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
