import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true, // reachable from your phone on the same Wi-Fi
    port: 5173,
    proxy: { "/api": "http://localhost:3001" },
  },
});
