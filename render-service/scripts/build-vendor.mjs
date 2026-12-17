import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(moduleDir, "..");
const outfile = path.resolve(root, "assets/vendor/three.iife.min.js");

fs.mkdirSync(path.dirname(outfile), { recursive: true });
await build({
  stdin: {
    contents: 'import * as THREE from "three"; window.THREE = THREE;',
    resolveDir: root,
    sourcefile: "three-entry.js",
    loader: "js",
  },
  bundle: true,
  format: "iife",
  minify: true,
  platform: "browser",
  target: ["es2020"],
  legalComments: "none",
  outfile,
});
console.log(`[build-vendor] bundled ${path.relative(root, outfile)}`);
