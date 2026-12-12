import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const authorityTarget = process.env.TOURANKI_SERVER_URL ?? "http://127.0.0.1:8080";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "touranki-public-shell",
      apply: "build",
      // Bind the worker to this exact release, including both lazy routes and unversioned public art.
      writeBundle({ dir }, bundle) {
        if (!dir) throw new Error("Missing PWA output directory");
        const paths = [
          "index.html", "app.webmanifest", "card-review.json", "role-review.json",
          ...Object.keys(bundle).filter(path => /^assets\/[\w.-]+\.(js|css)$/.test(path)),
        ];
        for (const folder of ["icons", "fonts", "cards", "materials", "portraits", "audio"]) {
          for (const file of readdirSync(join(dir, folder))) {
            if (/^[\w-]+\.(webp|png|svg|woff2|ttf|wav)$/.test(file)) paths.push(`${folder}/${file}`);
          }
        }
        const files: Record<string, string> = {};
        for (const path of paths.sort()) {
          const digest = createHash("sha256").update(readFileSync(join(dir, path))).digest("base64");
          files[path === "index.html" ? "/" : `/${path}`] = `sha256-${digest}`;
        }
        const worker = readFileSync("public/sw.js", "utf8");
        const version = createHash("sha256").update(worker).update(JSON.stringify(files)).digest("hex").slice(0, 16);
        writeFileSync(join(dir, "sw.js"), `self.release = ${JSON.stringify({ version, files })};\n${worker}`);
      },
    },
  ],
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
