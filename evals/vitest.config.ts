import path from "node:path";
import { defineConfig } from "vitest/config";

const root = path.resolve(__dirname, "..");
// Live model calls. Run on purpose, never as part of `npx vitest run`.
export default defineConfig({
  root,
  resolve: { alias: { "@": path.join(root, "src") } },
  test: { include: ["evals/**/*.eval.ts"], environment: "node", pool: "forks", testTimeout: 1_500_000 },
});
