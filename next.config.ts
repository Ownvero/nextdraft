import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  // Sign-in links and OAuth callbacks carry credentials in the request URL.
  logging: { incomingRequests: { ignore: [/\?/] } },
};

export default nextConfig;
