import { cp, mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

const root = process.cwd();
const out = join(root, "dist");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const file of ["index.html", "styles.css", "app.js", "hdr-codec.js"]) {
  await cp(join(root, file), join(out, file));
}

try {
  await stat(join(root, "public"));
  await cp(join(root, "public"), join(out, "public"), { recursive: true });
} catch {
  // This site has no required static assets beyond its source files.
}

console.log("Built static site to dist/");
