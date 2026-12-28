<?php
// Mounted only by DATASCOPE_QA=1 in the loopback development server; not in the ZIP.
add_action('wp_footer','datascope_qa_panel');
add_action('admin_footer','datascope_qa_panel');
function datascope_qa_panel(){
 if(!current_user_can('manage_options'))return;
 echo '<aside id="datascope-qa" aria-label="Development accessibility audit" style="padding:16px;background:white;color:black;border:2px solid black"><button type="button" id="datascope-run-audit">Run DataScope accessibility audit</button><pre id="datascope-audit-result" role="status" style="white-space:pre-wrap">Not run</pre></aside>';
 echo '<script src="'.esc_url(content_url('/datascope-qa/axe.min.js')).'"></script><script src="'.esc_url(content_url('/datascope-qa/audit.js')).'"></script>';
}
