import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const authorityTarget = process.env.TOURANKI_SERVER_URL ?? "http://127.0.0.1:8080";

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
        ws: true,
      },
    },
  },
  preview: {
    proxy: { "/api": { target: authorityTarget, changeOrigin: false, ws: true } },
  },
  build: {
    sourcemap: true,
  },
});
