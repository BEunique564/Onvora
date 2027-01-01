import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ONVORA — Connect. Procure. Grow.",
    short_name: "ONVORA",
    description:
      "ONVORA is an AI-assisted B2B procurement marketplace for Indian businesses — post requirements, compare verified supplier quotes, negotiate, award and track orders.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f4f6fa",
    theme_color: "#ea580c",
    lang: "en-IN",
    categories: ["business", "productivity", "finance"],
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
    shortcuts: [
      { name: "Post Requirement", short_name: "Post RFQ", url: "/requirements/new" },
      { name: "Find Vendors", short_name: "Vendors", url: "/vendors" },
      { name: "Orders", short_name: "Orders", url: "/orders" },
      { name: "Login", short_name: "Login", url: "/login" },
    ],
  };
}
