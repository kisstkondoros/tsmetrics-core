import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["cjs", "esm"],
  outDir: "lib",
  dts: true,
  sourcemap: true,
  clean: true,
  deps: {
    neverBundle: ["typescript"],
  },
});
