import "./loopback.mjs";
import { runCLI } from "@wp-playground/cli";
import { readFile, mkdir, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const instance = await runCLI({
  command: "server",
  port: 9403,
  wp: "6.8.3",
  php: "8.3",
  workers: 1,
  mount: [{ hostPath: resolve("fixtures"), vfsPath: "/fixtures" }],
  blueprint: {
    steps: [
      {
        step: "installPlugin",
        pluginData: {
          resource: "literal",
          name: "datascope-wp.zip",
          contents: new Uint8Array(
            await readFile(`dist/datascope-wp-${version}.zip`),
          ),
        },
        options: { activate: true },
      },
    ],
  },
});
const result = await instance.playground.run({
  code: `<?php
require '/wordpress/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
wp_set_password('datascope-local-test-only',1);
$id=wp_insert_user(['user_login'=>'denied','user_pass'=>'datascope-local-test-only','role'=>'subscriber']);
foreach (['chromium','firefox'] as $browser) {
 wp_insert_user(['user_login'=>'language_'.$browser,'user_pass'=>'datascope-local-test-only','role'=>'administrator']);
}
update_option('datascope_quota_count',200);update_option('datascope_quota_bytes',524288000);
echo json_encode(['wp'=>get_bloginfo('version'),'php'=>PHP_VERSION,'db'=>'SQLite','theme'=>get_stylesheet(),'plugin'=>get_plugin_data('/wordpress/wp-content/plugins/datascope-wp/datascope-wp.php')['Version']]);
`,
});
async function copyBench(host, vfs) {
  await instance.playground.mkdir(vfs);
  for (const item of await readdir(host, { withFileTypes: true })) {
    if (item.isDirectory())
      await copyBench(host + "/" + item.name, vfs + "/" + item.name);
    else
      await instance.playground.writeFile(
        vfs + "/" + item.name,
        new Uint8Array(await readFile(host + "/" + item.name)),
      );
  }
}
await copyBench(
  ".local/benchmark",
  "/wordpress/wp-content/datascope-benchmark",
);
await instance.playground.writeFile(
  "/wordpress/wp-content/datascope-benchmark/ready.txt",
  "ready",
);
await mkdir("test-results", { recursive: true });
await writeFile(
  "test-results/installation.json",
  new TextDecoder().decode(result.bytes),
);
console.log("DATASCOPE_E2E_READY http://127.0.0.1:9403/wp-login.php");
async function stop() {
  await instance[Symbol.asyncDispose]();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
