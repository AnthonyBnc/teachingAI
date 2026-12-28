import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The lesson-prep plugin's SKILL.md files are read by the lesson API at run time.
  outputFileTracingIncludes: { "/api/lesson": ["./plugins/lesson-prep/skills/**/*"] },
  async headers() {
    return [
      {
        // The Pro teacher model: cached for a day, then refreshed in the background, so opening
        // the classroom again (or in the projector window) doesn't download it again.
        source: "/models/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
};

export default nextConfig;
