import type { MetadataRoute } from "next";

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://www.ichigoichiematcha.fr").replace(/\/$/, "");
}

export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin$",
          "/admin/",
          "/api/",
          "/checkout$",
          "/checkout/",
          "/panier$",
          "/panier/",
          "/compte$",
          "/compte/",
          "/commande/",
          "/retrait$",
          "/retrait/",
          "/restock/desinscription",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
