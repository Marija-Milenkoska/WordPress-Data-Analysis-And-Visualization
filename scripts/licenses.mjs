import { readFile, readdir, writeFile } from "node:fs/promises";
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
const rows = [];
const notices = [];
const inventory = [];
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue;
  // Optional OS-specific packages may not exist on this host; lock metadata still records them.
  inventory.push({
    package: path.replace(/^.*node_modules\//, ""),
    version: entry.version,
    license: entry.license ?? "See upstream notice",
    development: !!entry.dev,
    optional: !!entry.optional,
  });
  if (entry.dev) continue;
  const pkg = JSON.parse(await readFile(`${path}/package.json`, "utf8"));
  rows.push(
    `| ${pkg.name} | ${pkg.version} | ${pkg.license || "See notice"} |`,
  );
  for (const name of await readdir(path)) {
    if (/^licen[sc]e(?:\.|$)/i.test(name))
      notices.push(
        `\n=== ${pkg.name} ${pkg.version} ===\n` +
          (await readFile(`${path}/${name}`, "utf8")),
      );
  }
}
await writeFile(
  "plugin/datascope-wp/THIRD-PARTY-NOTICES.txt",
  notices.join("\n"),
);
await writeFile(
  "docs/licenses.md",
  "# Dependency licenses\n\nGenerated from installed lockfile production packages. These MIT and GPL dependencies are used by the GPL-2.0-or-later plugin; individual copyright and license notices are included in the ZIP. Development tools are not shipped.\n\n| Package | Version | License |\n|---|---|---|\n" +
    rows.join("\n") +
    "\n\nDevelopment: WordPress Playground CLI GPL-2.0-or-later; TypeScript Apache-2.0; Vite, Vitest, Prettier and fflate MIT. Exact tool versions are pinned in package-lock.json. Node carries its upstream license in the local development dependency.\n",
);
console.log(`Recorded ${rows.length} runtime dependency licenses`);
await writeFile(
  "docs/dependency-inventory.json",
  JSON.stringify(inventory, null, 2) + "\n",
);
