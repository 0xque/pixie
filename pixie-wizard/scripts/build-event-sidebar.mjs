import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { compile } from "svelte/compiler";

const root = fileURLToPath(new URL("../components/querencia/orchard-sidebar/", import.meta.url));

const stylesheet = new Map();

await Promise.all(["client", "server"].map((target) => build({
  entryPoints: [join(root, target + ".ts")],
  outfile: join(root, "sidebar-" + target + ".mjs"),
  bundle: true,
  format: "esm",
  platform: target === "client" ? "browser" : "node",
  conditions: [target === "client" ? "browser" : "node"],
  minify: true,
  plugins: [{
    name: "compile-svelte-sidebar",
    setup(builder) {
      builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
        const compiled = compile(await readFile(path, "utf8"), {
          filename: relative(root, path),
          generate: target,
          css: "external",
        });
        if (target === "client" && compiled.css) stylesheet.set(path, compiled.css.code);
        return { contents: compiled.js.code, resolveDir: dirname(path), loader: "js" };
      });
    },
  }],
})));

await writeFile(join(root, "sidebar-generated.css"), [...stylesheet].sort().map(([, css]) => css).join("\n"));
