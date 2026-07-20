import { defineConfig } from "vitest/config";

// Backend harness tests only; the Vue frontend has its own vitest project.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.mjs"],
  },
});
