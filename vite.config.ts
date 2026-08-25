import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

// Config do Vite ajustada para conviver com o Tauri.
// A porta é fixa para o Tauri saber onde achar o dev server.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  // Evita que o Vite limpe o terminal e esconda erros do Rust.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // Não fica observando o backend Rust.
      ignored: ["**/src-tauri/**"],
    },
  },
  // Build pensado para o webview do Tauri.
  build: {
    target: "esnext",
    minify: "esbuild",
    sourcemap: false,
  },
});
