import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Бонусная Система 24 — Домашний доктор",
    short_name: "Бонус24",
    description: "Бонусная платформа центра медтехники, ортопедии и реабилитации «Домашний доктор»",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#10b981",
    icons: [
      {
        src: "/icon.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
