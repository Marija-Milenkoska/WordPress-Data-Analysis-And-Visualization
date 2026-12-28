import "./loopback.mjs";
import { runCLI } from "@wp-playground/cli";
import { resolve } from "node:path";
import { readFile, mkdir, writeFile } from "node:fs/promises";
const instance = await runCLI({
  command: "server",
  port: 9402,
  wp: "6.8.3",
  php: "8.3",
  workers: 1,
  mount: [
    { hostPath: resolve("fixtures"), vfsPath: "/fixtures" },
    { hostPath: resolve("tests"), vfsPath: "/tests" },
    {
      hostPath: resolve("plugin/datascope-wp"),
      vfsPath: "/wordpress/wp-content/plugins/datascope-wp",
    },
  ],
  blueprint: {
    steps: [
      { step: "activatePlugin", pluginPath: "datascope-wp/datascope-wp.php" },
    ],
  },
});
try {
  const result = await instance.playground.run({
    code: await readFile("tests/wordpress.php", "utf8"),
  });
  const output = new TextDecoder().decode(result.bytes);
  if (result.errors || result.exitCode || /Fatal error|Warning:/.test(output))
    throw Error(result.errors || output);
  console.log(output);
  const start = output.indexOf("{");
  const report = JSON.parse(output.slice(start));
  if (report.passed !== 165) throw Error("Incomplete WordPress test report");
  await mkdir("test-results", { recursive: true });
  await writeFile(
    "test-results/wordpress.json",
    JSON.stringify(report, null, 2),
  );
} finally {
  await instance[Symbol.asyncDispose]();
}
