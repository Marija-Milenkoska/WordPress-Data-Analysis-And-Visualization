import { defineConfig } from "vite";
export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  base: "./",
  build: {
    outDir: ".local/benchmark",
    emptyOutDir: true,
    lib: {
      entry: "tests/benchmark.ts",
      formats: ["es"],
      fileName: () => "benchmark.js",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  worker: { format: "es" },
});
