import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "fflate";
import { createHash } from "node:crypto";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const path = `dist/datascope-wp-${version}.zip`,
  bytes = await readFile(path),
  files = unzipSync(bytes),
  root = "datascope-wp/";
if (
  !strFromU8(files[root + "datascope-wp.php"]).includes("Version: " + version)
)
  throw Error("Plugin/package version mismatch");
if (
  Object.keys(files).some((p) =>
    /\.env|node_modules|\.local|\/tests\/|\.phar|\.sqlite|\.log/.test(p),
  )
)
  throw Error("Private/development files in ZIP");
const manifest = JSON.parse(
  strFromU8(files[root + "build/.vite/manifest.json"]),
);
for (const entry of Object.values(manifest))
  for (const asset of [entry.file, ...(entry.css ?? [])])
    if (!files[root + "build/" + asset]) throw Error("Missing asset " + asset);
for (const name of ["dataset", "analysis", "import"])
  if (!Object.keys(files).some((p) => p.includes(name + ".worker-")))
    throw Error("Missing worker " + name);
const hash = createHash("sha256").update(bytes).digest("hex");
if (!(await readFile(path + ".sha256", "utf8")).startsWith(hash))
  throw Error("Checksum mismatch");
console.log(
  JSON.stringify({
    version,
    files: Object.keys(files).length,
    bytes: bytes.length,
    sha256: hash,
    manifest: "complete",
  }),
);
