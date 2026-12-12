import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Domena do komunikatów w UI: wystarczy ALLOWED_EMAIL_DOMAIN (nie jest tajna).
  env: {
    NEXT_PUBLIC_ALLOWED_EMAIL_DOMAIN:
      process.env.NEXT_PUBLIC_ALLOWED_EMAIL_DOMAIN ?? process.env.ALLOWED_EMAIL_DOMAIN ?? "",
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
