import { defineConfig } from "tsup";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  external: ["node:sqlite"],
  clean: true,
  sourcemap: true,
  dts: false,
  banner: {
    js: "#!/usr/bin/env node",
  },
  onSuccess: async () => {
    const srcSkills = resolve("skills");
    const destSkills = resolve("dist", "skills");
    if (existsSync(srcSkills)) {
      mkdirSync(destSkills, { recursive: true });
      cpSync(srcSkills, destSkills, { recursive: true });
    }
  },
});
