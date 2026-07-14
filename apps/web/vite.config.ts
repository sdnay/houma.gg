import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  envDir: "../..",
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-auth": ["oidc-client-ts"],
          "vendor-data": ["swr", "zod"],
          "vendor-icons": ["lucide-react"],
          "vendor-react": ["react", "react-dom", "react-router"],
        },
      },
    },
  },
  server: {
    port: 4173,
    strictPort: false,
  },
});
