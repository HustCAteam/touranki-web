import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const authorityTarget = process.env.TOURANKI_SERVER_URL ?? "http://127.0.0.1:8787";

export default defineConfig({
  plugins: [react()],
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    proxy: {
      "/api": {
        target: authorityTarget,
        changeOrigin: false,
      },
    },
  },
  preview: {
    proxy: { "/api": { target: authorityTarget, changeOrigin: false } },
  },
  build: {
    sourcemap: true,
  },
});
