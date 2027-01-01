import type { MetadataRoute } from "next";

const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://onvora-web.onrender.com").replace(/\/+$/, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/vendors", "/login", "/register"],
        disallow: ["/api/", "/admin", "/dashboard", "/requirements", "/orders", "/disputes", "/settings", "/notifications"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
