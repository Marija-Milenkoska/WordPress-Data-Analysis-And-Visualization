document.getElementById('datascope-run-audit')?.addEventListener('click',async()=>{
 const output=document.getElementById('datascope-audit-result');output.textContent='Running…';
 try {const targets=[...document.querySelectorAll('#datascope-root,.datascope-viewer')];
 const report=await axe.run(targets,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}});
 output.textContent=JSON.stringify({violations:report.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),incomplete:report.incomplete.map(v=>v.id),passes:report.passes.length},null,2);
 }catch(e){output.textContent=e.message;}
});
