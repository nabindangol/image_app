import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createGenerateHandler, readGenerateConfig } from "./server/generate.ts";

/** Mounts the same /api/generate handler the production server uses (server/index.ts). */
function generateApi(): Plugin {
  function mount(server: { middlewares: { use: Function } }, mode: string) {
    // Prefix "" loads every .env variable for this server-side code only; the client
    // bundle still only receives VITE_* variables, and none are used.
    const handler = createGenerateHandler(readGenerateConfig(loadEnv(mode, process.cwd(), "")));
    server.middlewares.use("/api/generate", (req: any, res: any) => void handler(req, res));
  }
  return {
    name: "generate-api",
    configureServer(server) {
      mount(server, server.config.mode);
    },
    configurePreviewServer(server) {
      mount(server, server.config.mode);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), generateApi()],
});
