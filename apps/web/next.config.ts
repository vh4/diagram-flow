import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@wb/flow-core", "@wb/prd-core"],
};

export default nextConfig;
