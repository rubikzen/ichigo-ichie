import type { NextConfig } from "next";

const noIndexHeader = [
  {
    key: "X-Robots-Tag",
    value: "noindex, nofollow, noarchive",
  },
];

const privateOrderHeaders = [...noIndexHeader, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "private, no-store" }];

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.supabase.co" }
    ],
    minimumCacheTTL: 86400,
  },
  async headers() {
    return [
      { source: "/admin/:path*", headers: noIndexHeader },
      { source: "/api/:path*", headers: noIndexHeader },
      { source: "/checkout/:path*", headers: privateOrderHeaders },
      { source: "/panier/:path*", headers: noIndexHeader },
      { source: "/compte/:path*", headers: privateOrderHeaders },
      { source: "/retrait/:path*", headers: privateOrderHeaders },
      { source: "/commande/:path*", headers: privateOrderHeaders },
      { source: "/restock/desinscription/:path*", headers: privateOrderHeaders },
    ];
  },
};

export default nextConfig;
