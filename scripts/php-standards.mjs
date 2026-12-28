import { PHP } from "@php-wasm/universal";
import { loadNodeRuntime, createNodeFsMountHandler } from "@php-wasm/node";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
const fix = process.argv.includes("--fix");
const php = new PHP(
  await loadNodeRuntime("8.3", {
    emscriptenOptions: {
      processId: 1,
      print: (line) => console.log(line),
      printErr: (line) => console.error(line),
    },
  }),
);
php.mkdir("/project");
await php.mount("/project", createNodeFsMountHandler(resolve(".")));
// WASM has no terminal. Only its terminal probe may spawn a fixed failure process.
await php.setSpawnHandler((command, args) => {
  const probe = [command, ...args].join(" ");
  if (!/test -t|stty|tput|which tty/.test(probe))
    throw Error("Unexpected PHPCS subprocess: " + probe);
  return spawn(process.execPath, ["-e", "process.stdout.write(' '); process.exitCode=1"]);
});
const result = await php.cli([
  "php",
  "/project/.local/tools/" + (fix ? "phpcbf" : "phpcs") + ".phar",
  "--standard=/project/phpcs.xml",
  "/project/plugin/datascope-wp",
]);
console.log(await result.stdoutText);
const errors = await result.stderrText;
if (errors) console.error(errors);
const code = await result.exitCode;
process.exitCode = fix && code === 1 ? 0 : code;
php.exit();
