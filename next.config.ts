import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  outputFileTracingExcludes: {
    "*": [".rias-data/**", "./.rias-data/**", ".rias-data/**/*"],
  },
};

export default nextConfig;
