import "./loopback.mjs";
import { runCLI } from "@wp-playground/cli";
import { installPlugin } from "@wp-playground/blueprints";
import { readFile, writeFile, mkdir } from "node:fs/promises";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const instance = await runCLI({
  command: "server",
  port: 9405,
  wp: "6.8.3",
  php: "8.3",
  workers: 1,
  blueprint: {
    steps: [
      {
        step: "installPlugin",
        pluginData: {
          resource: "literal",
          name: "datascope-wp.zip",
          contents: new Uint8Array(
            await readFile("fixtures/releases/datascope-wp-0.4.0.zip"),
          ),
        },
        options: { activate: true },
      },
    ],
  },
});
const checks = [];
async function run(code) {
  const result = await instance.playground.run({
    code:
      '<?php require "/wordpress/wp-load.php"; require_once ABSPATH."wp-admin/includes/plugin.php"; wp_set_current_user(1); ' +
      code,
  });
  const text = new TextDecoder().decode(result.bytes);
  if (result.errors || result.exitCode || /Fatal error|Warning:/.test(text))
    throw Error(result.errors || text);
  return JSON.parse(text);
}
try {
  const before = await run(`
 $d=(object)['schemaVersion'=>1,'title'=>'Release fixture','columns'=>[(object)['id'=>'c_1','name'=>'Value','type'=>'number','nullable'=>true]],'rows'=>[(object)['c_1'=>10],(object)['c_1'=>20]]];
 function req($kind,$data){$r=new WP_REST_Request('POST','/datascope/v1/'.$kind);$r->set_header('Content-Type','application/json');$r->set_header('X-WP-Nonce',wp_create_nonce('wp_rest'));$r->set_body(wp_json_encode($data));$v=rest_do_request($r);if($v->get_status()!==201)throw new Exception(wp_json_encode($v->get_data()));return $v->get_data();}
 $data=req('datasets',$d);$dash=req('dashboards',(object)['configVersion'=>1,'datasetId'=>$data['id'],'datasetRevision'=>1,'title'=>'Release dashboard','filters'=>[],'widgets'=>[(object)['id'=>'w_1','kind'=>'table','title'=>'Rows']]]);
 global $wpdb;$backup=[];foreach(['datasets','dashboards','prototypes'] as $kind)$backup[$kind]=$wpdb->get_results('SELECT * FROM '.$wpdb->prefix.'datascope_'.$kind,ARRAY_A);
 file_put_contents('/tmp/datascope-backup.json',wp_json_encode($backup));
 update_option('datascope_schema_version','1');
 deactivate_plugins('datascope-wp/datascope-wp.php');
 echo wp_json_encode(['dataset'=>$data['id'],'dashboard'=>$dash['id'],'hash'=>hash('sha256',wp_json_encode($backup)),'retained'=>count($backup['datasets'])===1]);`);
  if (!before.retained) throw Error("Deactivation lost data");
  checks.push("old ZIP installation and deactivation retain records");
  await installPlugin(instance.playground, {
    pluginData: new File(
      [await readFile(`dist/datascope-wp-${version}.zip`)],
      "datascope-wp.zip",
    ),
    ifAlreadyInstalled: "overwrite",
    options: { activate: true },
  });
  const after = await run(
    `global $wpdb;$data=[];foreach(['datasets','dashboards','prototypes'] as $kind)$data[$kind]=$wpdb->get_results('SELECT * FROM '.$wpdb->prefix.'datascope_'.$kind,ARRAY_A);echo wp_json_encode(['hash'=>hash('sha256',wp_json_encode($data)),'schema'=>get_option('datascope_schema_version'),'version'=>get_plugin_data(WP_PLUGIN_DIR.'/datascope-wp/datascope-wp.php')['Version'],'shortcode'=>str_contains(DataScope\\Store::shortcode(['id'=>${before.dashboard}]),'data-dashboard-id')]);`,
  );
  if (
    after.hash !== before.hash ||
    after.schema !== "3" ||
    after.version !== version ||
    !after.shortcode
  )
    throw Error("Upgrade mismatch " + JSON.stringify(after));
  checks.push(
    "upgrade from 0.4 ZIP preserves dataset/dashboard bytes and migrates schema",
  );
  const restored = await run(
    `global $wpdb;$backup=json_decode(file_get_contents('/tmp/datascope-backup.json'),true);foreach(['dashboards','datasets','prototypes'] as $kind){$wpdb->query('DELETE FROM '.$wpdb->prefix.'datascope_'.$kind);foreach($backup[$kind] as $row)$wpdb->insert($wpdb->prefix.'datascope_'.$kind,$row);} $actual=[];foreach(['datasets','dashboards','prototypes'] as $kind)$actual[$kind]=$wpdb->get_results('SELECT * FROM '.$wpdb->prefix.'datascope_'.$kind,ARRAY_A);echo wp_json_encode(['hash'=>hash('sha256',wp_json_encode($actual))]);`,
  );
  if (restored.hash !== before.hash) throw Error("Backup restore mismatch");
  checks.push("private plugin-data backup restored byte-for-byte");
  await installPlugin(instance.playground, {
    pluginData: new File(
      [await readFile("fixtures/releases/datascope-wp-0.4.0.zip")],
      "datascope-wp.zip",
    ),
    ifAlreadyInstalled: "overwrite",
    options: { activate: true },
  });
  const rollback = await run(
    `echo wp_json_encode(['version'=>get_plugin_data(WP_PLUGIN_DIR.'/datascope-wp/datascope-wp.php')['Version'],'title'=>DataScope\\Store::row('datasets',${before.dataset})->title]);`,
  );
  if (rollback.version !== "0.4.0" || rollback.title !== "Release fixture")
    throw Error("Rollback failed");
  checks.push("rollback to 0.4 ZIP can read restored records");
  await installPlugin(instance.playground, {
    pluginData: new File(
      [await readFile(`dist/datascope-wp-${version}.zip`)],
      "datascope-wp.zip",
    ),
    ifAlreadyInstalled: "overwrite",
    options: { activate: true },
  });
  const removal = await run(
    `global $wpdb;define('WP_UNINSTALL_PLUGIN','datascope-wp/datascope-wp.php');require WP_PLUGIN_DIR.'/datascope-wp/uninstall.php';$retained=$wpdb->get_var('SELECT COUNT(*) FROM '.$wpdb->prefix.'datascope_datasets')==1;update_option('datascope_delete_on_uninstall',true);require WP_PLUGIN_DIR.'/datascope-wp/uninstall.php';echo wp_json_encode(['retained'=>$retained,'removed'=>$wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s',$wpdb->esc_like($wpdb->prefix.'datascope_datasets')))===null]);`,
  );
  if (!removal.retained || !removal.removed)
    throw Error("Uninstall policy failed");
  checks.push("default uninstall retains; opt-in uninstall removes");
  await mkdir("test-results", { recursive: true });
  await writeFile(
    "test-results/release.json",
    JSON.stringify(
      { version, wordpress: "6.8.3", php: "8.3", database: "SQLite", checks },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, checks }, null, 2));
} finally {
  await instance[Symbol.asyncDispose]();
}
