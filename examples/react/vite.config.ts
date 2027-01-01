import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import qiankun from "vite-plugin-qiankun-lite";
import packageJson from "./package.json" with { type: "json" };

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    qiankun({ name: packageJson.name, sandbox: !!process.env.VITE_SANDBOX }),
  ],
  server: {
    cors: true,
    origin: "*",
  },
});
