import type { Modulo, Role } from "./mock-data"

export type Nivel = "corretor" | "gestor" | "master"

// Agência: sem módulo de Locação. Os perfis "*_vendas" e "*_locacao" existem só por compatibilidade com dados antigos.
export const ROLE_LIST: Role[] = ["gestor_master", "gestor", "corretor", "visitante"]

export const ROLE_LABEL: Record<Role, string> = {
  corretor: "Consultor",
  gestor: "Gestor",
  gestor_master: "Gestor Master",
  corretor_vendas: "Consultor",
  gestor_vendas: "Gestor",
  corretor_locacao: "Consultor",
  gestor_locacao: "Gestor",
  visitante: "Visitante (somente leitura)",
}

// Agrupamento para os selects de perfil (Gestão de Acessos / Admin)
export const ROLE_GROUPS: { label: string; roles: Role[] }[] = [
  { label: "Acesso completo", roles: ["gestor_master"] },
  { label: "Equipe", roles: ["gestor", "corretor"] },
  { label: "Apresentação", roles: ["visitante"] },
]

export function nivelRole(role: Role): Nivel {
  if (role === "gestor_master") return "master"
  if (role === "visitante") return "gestor"
  if (role === "corretor" || role === "corretor_vendas" || role === "corretor_locacao") return "corretor"
  return "gestor"
}

export function isGestorNivel(role: Role): boolean {
  return nivelRole(role) !== "corretor"
}
export function isSomenteLeitura(role: Role | undefined | null): boolean {
  return role === "visitante"
}

export function isMaster(role: Role): boolean {
  return role === "gestor_master"
}

// Admin (gestão de equipe/acessos) fica restrito ao gestor legado ou master
export function isAdminRole(role: Role): boolean {
  return role === "gestor" || role === "gestor_master"
}

// Qualquer gestor (inclusive de módulo, ex.: gestor_locacao) gerencia a equipe
export function podeGerenciarEquipe(role: Role): boolean {
  return isGestorNivel(role)
}

export function modulosRole(role: Role): Modulo[] {
  // O módulo de Locação está desligado nesta agência: todo perfil acessa só o módulo comercial ("vendas").
  void role
  return ["vendas"]
}

export function podeModulo(role: Role, modulo: Modulo): boolean {
  return modulosRole(role).includes(modulo)
}

export function podeVendas(role: Role): boolean {
  return podeModulo(role, "vendas")
}

export function podeLocacao(role: Role): boolean {
  return podeModulo(role, "locacao")
}

// Corretores "de carteira" (atribuíveis a leads) dentro de um módulo
export function isCorretorDe(role: Role, modulo: Modulo): boolean {
  if (role === "corretor") return true
  if (modulo === "vendas") return role === "corretor_vendas"
  return role === "corretor_locacao"
}

// Página de gestão de um módulo exige nível gestor + acesso ao módulo
export function podeGerenciar(role: Role, modulo: Modulo): boolean {
  return isGestorNivel(role) && podeModulo(role, modulo)
}

// Rota inicial após login
export function homeDaRole(role: Role): string {
  const locacaoSo = podeLocacao(role) && !podeVendas(role)
  if (locacaoSo) return isGestorNivel(role) ? "/locacao/dashboard" : "/locacao"
  return isGestorNivel(role) ? "/dashboard-gestao" : "/painel-corretor"
}
