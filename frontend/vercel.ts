import type { VercelConfig } from "@vercel/config/v1";

const configuredOrigin = process.env.COFRIN_API_ORIGIN;
if (!configuredOrigin) throw new Error("Configure COFRIN_API_ORIGIN com a origem real do backend antes de publicar.");
const backend = new URL(configuredOrigin);
if (backend.protocol !== "https:" || backend.username || backend.password || backend.pathname !== "/" || backend.search || backend.hash)
  throw new Error("COFRIN_API_ORIGIN deve ser somente uma origem HTTPS, sem credenciais ou caminho.");

export const config: VercelConfig = {
  framework: "vite",
  installCommand: "npm ci --include=dev --prefix ..",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  rewrites: [
    { source: "/api/:path*", destination: `${backend.origin}/api/:path*` },
    { source: "/avatars/:path*", destination: `${backend.origin}/avatars/:path*` },
    { source: "/covers/:path*", destination: `${backend.origin}/covers/:path*` },
    { source: "/((?!api(?:/|$)|avatars(?:/|$)|covers(?:/|$)|assets(?:/|$)).*)", destination: "/index.html" },
  ],
};
