import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["192.168.0.112"],
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "http://localhost:9055/api/:path*",
      },
    ];
  },
};

export default nextConfig;
