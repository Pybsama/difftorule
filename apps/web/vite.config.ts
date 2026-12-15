import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes("read-excel-file") || id.includes("write-excel-file")) {
            return "xlsx-io";
          }
          if (id.includes("node_modules/react")) {
            return "react-vendor";
          }
          if (id.includes("packages/fixtures")) {
            return "fixtures-data";
          }
          return undefined;
        },
      },
    },
  },
});
