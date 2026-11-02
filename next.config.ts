import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  experimental: {
    // Blank-session .fit uploads. Default is 1mb; stays under Vercel's 4.5MB request limit.
    serverActions: { bodySizeLimit: '4mb' },
  },
};

export default nextConfig;
