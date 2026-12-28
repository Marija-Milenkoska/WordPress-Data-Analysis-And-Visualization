import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
await mkdir(".local", { recursive: true });
const clean = await mkdtemp(resolve(".local/clean-build-"));
for (const path of [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "vite.config.ts",
  "frontend",
  "plugin",
  "scripts",
])
  await cp(path, join(clean, path), {
    recursive: true,
    filter: (p) =>
      !p.replaceAll("\\", "/").includes("plugin/datascope-wp/build"),
  });
const npm = process.env.npm_execpath;
if (!npm) throw Error("Run with npm run verify:clean");
async function run(args) {
  await new Promise((ok, fail) => {
    const p = spawn(process.execPath, [npm, ...args], {
      cwd: clean,
      stdio: "inherit",
      env: process.env,
    });
    p.on("error", fail);
    p.on("exit", (code) =>
      code === 0 ? ok() : fail(Error("Clean build failed: " + args.join(" "))),
    );
  });
}
await run(["ci"]);
await run(["run", "build"]);
await run(["run", "package"]);
await run(["run", "verify:package"]);
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const file = `dist/datascope-wp-${version}.zip`;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const expected = hash(await readFile(file)),
  actual = hash(await readFile(join(clean, file)));
if (expected !== actual) throw Error("Clean ZIP differs from workspace ZIP");
await mkdir("test-results", { recursive: true });
await writeFile(
  "test-results/clean-build.json",
  JSON.stringify(
    { version, sha256: actual, identical: true, node: process.version },
    null,
    2,
  ),
);
console.log("Clean installation produces identical ZIP: " + actual);
