import "./loopback.mjs";
import { runCLI } from "@wp-playground/cli";
import { resolve } from "node:path";
import { mkdirSync, existsSync, chmodSync, readdirSync } from "node:fs";
import {readFile,copyFile,mkdir,unlink} from 'node:fs/promises';
const qa=process.env.DATASCOPE_QA==='1';
if(qa){await mkdir('.local/wordpress/wp-content/datascope-qa',{recursive:true});await copyFile('node_modules/axe-core/axe.min.js','.local/wordpress/wp-content/datascope-qa/axe.min.js');await copyFile('tests/audit.js','.local/wordpress/wp-content/datascope-qa/audit.js');}
const qaPlugin=resolve('.local/wordpress/wp-content/mu-plugins/datascope-qa.php');
if(qa){await mkdir('.local/wordpress/wp-content/mu-plugins',{recursive:true});await copyFile('tests/browser-qa.php',qaPlugin);}
else if(existsSync(qaPlugin))await unlink(qaPlugin);
mkdirSync(".local/wordpress", { recursive: true });
// OneDrive can restore the Windows ReadOnly attribute on directories between
// runs. WASM SQLite interprets it as a read-only database directory and cannot
// create its journal. Normalize only our generated development database tree.
function writableDatabase(path) {
  if (!existsSync(path)) return;
  chmodSync(path, 0o700);
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory()) writableDatabase(resolve(path, entry.name));
    else if (entry.isFile()) chmodSync(resolve(path, entry.name), 0o600);
  }
}
if (process.platform === "win32")
  writableDatabase(".local/wordpress/wp-content/database");
const port = Number(process.env.DATASCOPE_PORT || 9400);
const instance = await runCLI({
  command: "server",
  port,
  wp: "6.8.3",
  php: "8.3",
  login: true,
  workers: 1,
  wordpressInstallMode: existsSync(".local/wordpress/wp-load.php")
    ? "install-from-existing-files-if-needed"
    : "download-and-install",
  "mount-before-install": [
    { hostPath: resolve(".local/wordpress"), vfsPath: "/wordpress" },
  ],
  mount: [
    {hostPath:resolve('fixtures'),vfsPath:'/fixtures'},
    {
      hostPath: resolve("plugin/datascope-wp"),
      vfsPath: "/wordpress/wp-content/plugins/datascope-wp",
    },
  ],
  blueprint: {
    landingPage: "/wp-admin/admin.php?page=datascope",
    steps: [
      { step: "activatePlugin", pluginPath: "datascope-wp/datascope-wp.php" },
    ],
  },
});
console.log(
  `DataScope WordPress: http://127.0.0.1:${port}/wp-admin/admin.php?page=datascope`,
);
if(process.env.DATASCOPE_DEMO==='1'){
 const seeded=await instance.playground.run({code:await readFile('tests/demo-seed.php','utf8')});
 console.log('Demo: '+new TextDecoder().decode(seeded.bytes));
}
async function stop() {
  await instance[Symbol.asyncDispose]();
  if(qa&&existsSync(qaPlugin))await unlink(qaPlugin);
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
