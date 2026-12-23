'use strict';
/* ===== 8. METRICS ===== */
const slOk=o=>o.wait<=chan(o.channel).slaSec;
function metrics(a){const ans=a.filter(o=>o.acceptedAt),ab=a.filter(o=>o.status==='abandoned'),end=a.filter(o=>o.status==='ended'),den=ans.length+ab.length;return{total:a.length,handled:end.length,answered:ans.length,pending:a.filter(o=>['queued','pending','active'].includes(o.status)).length,abandoned:ab.length,sl:den?ans.filter(slOk).length/den:null,scr:den?ans.length/den:null,aht:avg(end.map(o=>o.aht)),fcr:end.length?end.filter(o=>o.fcr).length/end.length:null,csat:avg(end.filter(o=>o.csat).map(o=>o.csat))}}
function tmetrics(a){const done=a.filter(isDone),late=t=>(t.resolvedAt||now())>t.dueAt;return{total:a.length,open:a.filter(t=>['Open','Assigned','Reopened'].includes(t.status)).length,prog:a.filter(t=>['On Progress','Escalated'].includes(t.status)).length,pending:a.filter(t=>t.status==='Pending').length,closed:a.filter(t=>t.status==='Closed').length,done:done.length,overdue:a.filter(t=>!isDone(t)&&t.dueAt<now()).length,rate:a.length?done.length/a.length:null,sla:a.length?a.filter(t=>!late(t)).length/a.length:null,hrs:avg(done.filter(t=>t.resolvedAt).map(t=>(t.resolvedAt-t.createdAt)/HR))}}
const days=(n)=>Array.from({length:n},(_,i)=>sod()-(n-1-i)*DAY);
const onDay=(a,d,k='startedAt')=>a.filter(o=>o[k]>=d&&o[k]<d+DAY);
