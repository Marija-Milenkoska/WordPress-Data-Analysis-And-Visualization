import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "plugin/datascope-wp/build",
    emptyOutDir: true,
    manifest: true,
    rollupOptions: { input: ["frontend/main.tsx", "frontend/embed.tsx"] },
  },
  worker: { format: "es" },
});
