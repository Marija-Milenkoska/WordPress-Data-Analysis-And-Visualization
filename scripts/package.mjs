import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { zipSync } from "fflate";
import { createHash } from "node:crypto";
const root = "plugin/datascope-wp";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
await readFile(join(root, "build/.vite/manifest.json")); // Fail if production assets have not been built.
const files = {};
async function walk(dir, prefix) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name),
      key = `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink())
      throw Error("Symlink cannot be packaged: " + path);
    const relative = key.replace("datascope-wp/", "");
    if (
      !/^(?:build\/|includes\/|contracts\/|languages\/|datascope-wp\.php$|uninstall\.php$|LICENSE\.txt$|THIRD-PARTY-NOTICES\.txt$)/.test(
        relative,
      ) &&
      !["build", "includes", "contracts", "languages"].includes(relative)
    )
      throw Error("Unexpected plugin file: " + path);
    if (entry.isDirectory()) await walk(path, key);
    else
      files[key] = [
        new Uint8Array(await readFile(path)),
        { mtime: new Date(2020, 0, 1, 0, 0, 0) },
      ];
  }
}
await walk(root, "datascope-wp");
await mkdir("dist", { recursive: true });
const zip = zipSync(files, { level: 6 });
await writeFile(`dist/datascope-wp-${version}.zip`, zip);
await writeFile(
  `dist/datascope-wp-${version}.zip.sha256`,
  createHash("sha256").update(zip).digest("hex") +
    `  datascope-wp-${version}.zip\n`,
);
console.log(
  `Packaged ${Object.keys(files).length} plugin files to dist/datascope-wp-${version}.zip`,
);
