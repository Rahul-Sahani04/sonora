/** @type {import('next').NextConfig} */
const nextConfig = {
  // Tauri serves the pre-rendered `out/` directory; no Node server is shipped.
  output: 'export',
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
