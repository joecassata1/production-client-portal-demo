import type { NextConfig } from "next";
import { BASE_PATH } from "./lib/portal";

const nextConfig: NextConfig = {
  basePath: BASE_PATH,
  images: { unoptimized: true },
  // Portal demo on Workers: keep Prisma out of the bundle so OpenNext can patch it for workerd.
  // Portal nav and planning tabs prefetch whole pages (prefetch={true}) so
  // clicks are instant; keep those prefetches for 60 s instead of 5 min so
  // a page reached by a tab is never more than a minute behind.
  experimental: { staleTimes: { static: 60 } },
  serverExternalPackages: ["@prisma/client", ".prisma/client"],
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
};

export default nextConfig;
