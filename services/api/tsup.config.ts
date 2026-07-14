import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  platform: "node",
  sourcemap: true,
  clean: true,
  noExternal: ["@lol/domain"],
});
