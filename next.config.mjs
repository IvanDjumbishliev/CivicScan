const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const config = {
  experimental: { cpus: 2 },
  poweredByHeader: false,
  // A self-contained server build (Dockerfile's production stage), with only the files that
  // build actually needs, instead of shipping the full node_modules tree.
  output: "standalone",
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default config;
