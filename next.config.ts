import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Profiles are read with fs from the file named in PROFILES_FILE, so ship every cache file.
  outputFileTracingIncludes: {
    "/api/chat": ["./data/profiles.*.json"],
  },
};

export default nextConfig;
