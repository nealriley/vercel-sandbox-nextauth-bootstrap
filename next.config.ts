import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Pin turbopack root to this directory to avoid crawling parent lockfiles
  // when used inside a monorepo.
  turbopack: {
    root: projectRoot,
  },

  // Exclude Node.js-only packages from the Webpack bundle so they are
  // require()'d at runtime from node_modules instead.
  // @vercel/sandbox and @upstash/redis use native bindings / node: imports;
  // next-auth relies on Node.js crypto/session APIs.
  serverExternalPackages: ["@vercel/sandbox", "@upstash/redis", "next-auth"],
};

export default nextConfig;
