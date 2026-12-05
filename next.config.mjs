import { tabPaths } from "./lib/list-view.js";
export default {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["pg"],
  async rewrites() {
    return Object.values(tabPaths).map((source) => ({
      source,
      destination: "/",
    }));
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};
