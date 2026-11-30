/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    // Módulo de Locação desligado: rotas antigas voltam ao painel.
    return [{ source: "/locacao/:path*", destination: "/dashboard-gestao", permanent: false }]
  },
  images: {
    qualities: [75, 80],
    remotePatterns: [
      { protocol: 'https', hostname: '**.supabase.co' },
      { protocol: 'https', hostname: '**.fbcdn.net' },
      { protocol: 'https', hostname: '**.facebook.com' },
      { protocol: 'https', hostname: '**.fbsbx.com' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'http', hostname: 'localhost' },
      { protocol: 'http', hostname: '127.0.0.1' },
    ],
  },
}

export default nextConfig
