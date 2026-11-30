import LoginForm from "@/components/LoginForm"
import { fetchBrandServer } from "@/lib/brand-server"
import { BRAND_DEFAULTS } from "@/lib/master"
import { TextoAnimado } from "@/components/ui/motion"
import { LogoMarca } from "@/components/logo-marca"

// Página server-side: a logo da marca sai NO HTML (zero dependência de JS/hidratação).
export default async function LoginPage() {
  const brand = await fetchBrandServer().catch(() => BRAND_DEFAULTS)
  const marca = brand.logo_url || "/logo-ga-marca.png"

  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Painel de marca: o logotipo completo sobre preto absoluto, como no site. */}
      <aside aria-hidden className="relative hidden overflow-hidden border-r border-border bg-black lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_30%_20%,rgb(255_255_255/0.07),transparent_70%)]" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <p className="surgir text-xs font-light uppercase tracking-[0.25em] text-foreground/50" style={{ ["--d" as string]: "200ms" }}>
            Painel de gestão
          </p>
          <div className="reveal flex flex-1 items-center justify-center" style={{ ["--d" as string]: "300ms" }}>
            <LogoMarca src="/logo-ga-completo.png" alt="" prioridade largura={349} altura={370} className="h-auto w-56 xl:w-64" />
          </div>
          <p className="max-w-sm text-balance text-[28px] font-light leading-[1.15] tracking-[-0.02em] text-foreground">
            <TextoAnimado texto="Leads, clientes e resultados em um só lugar" atraso={900} />
          </p>
        </div>
      </aside>

      <section className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <LogoMarca src={marca} alt={brand.brand_name} prioridade largura={96} altura={86} className="reveal mb-10 h-12 w-auto lg:hidden" />
          <p className="reveal mb-3 text-xs font-light uppercase tracking-[0.25em] text-muted-foreground" style={{ ["--d" as string]: "100ms" }}>
            {brand.brand_name}
          </p>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]"><TextoAnimado texto="Entrar" atraso={150} /></h1>
          <p className="reveal mb-8 mt-1 text-sm text-muted-foreground" style={{ ["--d" as string]: "350ms" }}>Acesse sua conta para continuar</p>
          <div className="reveal" style={{ ["--d" as string]: "450ms" }}><LoginForm /></div>
        </div>
      </section>
    </main>
  )
}
