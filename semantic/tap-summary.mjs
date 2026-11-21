// Reads a TAP artifact without launching anything.
// Purpose: make "this check did not run" distinguishable from "this check ran and failed".
// A missing or summary-less artifact is reported as not-run, never as a pass.
export function summarizeTap(text){
  if(text===null||text===undefined)return{present:false,bytes:0,pass:null,fail:null,skipped:null,todo:null,failing:[]};
  const count=name=>{const m=text.match(new RegExp('^# '+name+' (\\d+)[ \\t]*$','m'));return m?Number(m[1]):null;};
  return{present:true,bytes:Buffer.byteLength(text),pass:count('pass'),fail:count('fail'),skipped:count('skipped'),todo:count('todo'),failing:[...text.matchAll(/^not ok \d+ - (.+)$/gm)].map(m=>m[1].trim())};
}
export function describeTap(summary){
  if(!summary.present)return 'no test artifact was written; this check did not run, which is not a pass';
  if(summary.pass===null||summary.fail===null)return 'the test artifact has no TAP summary ('+summary.bytes+' bytes); this check did not run, which is not a pass';
  return 'pass='+summary.pass+' fail='+summary.fail+' skipped='+summary.skipped+' todo='+summary.todo+(summary.failing.length?'; failing: '+summary.failing.join(' | '):'');
}
