import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    // Должно совпадать с location /static/ в nginx.conf
    assetsDir: "static"
  },
  server: {
    port: Number(process.env.WEB_PORT ?? 5173)
  }
});
