import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Course JSON is read at runtime via fs (src/lib/content/load.ts), which the
  // build-output file tracer cannot see — include it explicitly so standalone/
  // Vercel deploys ship the content files.
  outputFileTracingIncludes: {
    "/*": ["content/courses/**/*"],
  },
};

export default nextConfig;
