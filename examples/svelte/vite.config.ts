import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import qiankun from "vite-plugin-qiankun-lite";
import packageJson from "./package.json" with { type: "json" };

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    svelte(),
    qiankun({ name: packageJson.name, sandbox: !!process.env.VITE_SANDBOX }),
  ],
  server: {
    cors: true,
    origin: "*",
  },
});
