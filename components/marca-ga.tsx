import { LogoMarca } from "@/components/logo-marca"

/** Marca GA da sidebar: monograma + assinatura. Usada quando a marca salva no banco não define outro logo. */
export function MarcaGA({ compact = false, src }: { compact?: boolean; src?: string }) {
  return (
    <div className="flex items-center gap-3">
      <LogoMarca src={src || "/logo-ga-marca.png"} alt="GA" prioridade largura={80} altura={72} className={compact ? "h-7 w-auto" : "h-9 w-auto"} />
      <span className="text-[10px] font-light uppercase leading-tight tracking-[0.22em] text-sidebar-foreground/70">
        Gestão de
        <br />
        Tráfego
      </span>
    </div>
  )
}
