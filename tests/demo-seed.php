<?php
require_once '/wordpress/wp-load.php';
wp_set_current_user(1);
$saved=get_option('datascope_demo_v05');
if($saved){echo wp_json_encode($saved);return;}
$manifest=json_decode(file_get_contents('/fixtures/demo/manifest.json'));
$ids=[];
foreach($manifest as $sample){
 $columns=[];$rows=[];
 foreach($sample->columns as $i=>$c)$columns[]=(object)['id'=>'c_'.($i+1),'name'=>$c[0],'type'=>$c[1],'nullable'=>true];
 foreach($sample->rows as $values){$r=new stdClass;foreach($values as $i=>$v)$r->{'c_'.($i+1)}=$v;$rows[]=$r;}
 $dataset=(object)['schemaVersion'=>1,'title'=>$sample->title,'columns'=>$columns,'rows'=>$rows];
 $request=new WP_REST_Request('POST','/datascope/v1/datasets');$request->set_header('X-WP-Nonce',wp_create_nonce('wp_rest'));$request->set_body(wp_json_encode($dataset));
 $response=rest_do_request($request);if($response->get_status()!==201)throw new Exception(wp_json_encode($response->get_data()));
 $datasetId=$response->get_data()['id'];
 $category=$sample->name==='sales'?'c_2':'c_1';
 $config=['configVersion'=>1,'datasetId'=>$datasetId,'datasetRevision'=>1,'title'=>$sample->title,'description'=>'Синтетички пример — измислени вредности за демонстрација.','filters'=>[],
 'widgets'=>[
  ['id'=>'w_total','kind'=>'kpi','title'=>'Вкупно','width'=>'half','aggregation'=>['op'=>'sum','columnId'=>'c_3']],
  ['id'=>'w_bar','kind'=>'chart','title'=>'По категорија','width'=>'half','chart'=>['type'=>'bar','x'=>$category,'aggregation'=>['op'=>'sum','columnId'=>'c_3'],'title'=>$sample->title]],
  ['id'=>'w_table','kind'=>'table','title'=>'Изворни податоци','width'=>'full']
 ]];
 $request=new WP_REST_Request('POST','/datascope/v1/dashboards');$request->set_header('X-WP-Nonce',wp_create_nonce('wp_rest'));$request->set_body(wp_json_encode($config));
 $response=rest_do_request($request);if($response->get_status()!==201)throw new Exception(wp_json_encode($response->get_data()));
 $ids[]=$response->get_data()['id'];
}
$content='<p>Локална демонстрација со синтетички податоци. Секој приказ има независни филтри.</p>';
foreach($ids as $id)$content.='<!-- wp:shortcode -->[datascope_dashboard id="'.$id.'"]<!-- /wp:shortcode -->';
$page=wp_insert_post(['post_title'=>'DataScope — три синтетички примери','post_type'=>'page','post_status'=>'publish','post_content'=>$content],true);
if(is_wp_error($page))throw new Exception($page->get_error_message());
$result=['pageId'=>$page,'url'=>get_permalink($page),'dashboardIds'=>$ids];update_option('datascope_demo_v05',$result,false);echo wp_json_encode($result);
