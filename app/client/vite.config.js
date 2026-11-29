import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Во время разработки Vite отдаёт клиент на 5173, а REST и Socket.IO проксирует
// на Flask-сервер (8000): так браузер видит одно происхождение и cookie сессии
// подходит и для /api, и для /socket.io.
// Порты можно переопределить: API_PORT=8101 CLIENT_PORT=5181 npm run dev (несколько копий на одной машине).
const backend = `http://127.0.0.1:${process.env.API_PORT || 8000}`;
const clientPort = Number(process.env.CLIENT_PORT || 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: clientPort,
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
