import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Во время разработки Vite отдаёт клиент на 5173, а REST и Socket.IO проксирует
// на Flask-сервер (8000): так браузер видит одно происхождение и cookie сессии
// подходит и для /api, и для /socket.io.
const backend = "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": backend,
      "/socket.io": { target: backend, ws: true },
    },
  },
  preview: { port: 5173, strictPort: true },
  build: { outDir: "dist" },
  test: {
    environment: "node",
    include: ["src/**/*.test.js"],
  },
});
