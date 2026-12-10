import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@imagidraft/engine": path.resolve("packages/engine/src/index.ts"),
      "@imagidraft/parts": path.resolve("packages/parts/src/index.ts"),
      "@imagidraft/render": path.resolve("packages/render/src/index.ts"),
    },
  },
  test: { include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"] },
});
