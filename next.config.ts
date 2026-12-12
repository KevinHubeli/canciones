import type { NextConfig } from "next";

// Solo headers seguros que no pueden romper nada: a propósito NO hay una CSP de
// scripts (los scripts inline de Next y el service worker se verían afectados).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // La app no se muestra dentro de iframes de otros sitios.
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // La app no usa cámara, micrófono ni ubicación: se apagan por si se inyecta algo.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  // Sin includeSubDomains ni preload: no se compromete a otros subdominios del dominio.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // El service worker y sus reglas tienen que revalidarse siempre: si el
      // navegador los guarda en caché, una corrección tarda días en llegar.
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
      {
        source: "/sw-rules.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

export default nextConfig;
