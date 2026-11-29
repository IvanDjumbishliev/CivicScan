const config = {
  experimental: { cpus: 2 },
  poweredByHeader: false,
  async headers() {
    return ["/operator", "/scan", "/reports"].map((source) => ({
      source,
      headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }],
    }));
  },
};
export default config;
