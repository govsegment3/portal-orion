'use strict';
/* ===== 22. START ===== */
DB=store.load();if(!DB){DB=seed();store.save()}
sid = null;
SS.set("kn_sid", null);
addEventListener('hashchange',()=>{if($('#gsr'))$('#gsr').innerHTML='';render()});
addEventListener('storage',e=>{if(e.key===KEY){store.sync();softRefresh()}});
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(paint,120)});
let act=now(),warned=false,wrote=now();['mousemove','keydown','click','touchstart'].forEach(k=>addEventListener(k,()=>{act=now();warned=false},{passive:true}));
setInterval(()=>{$$('[data-since]').forEach(e=>e.textContent=F.dur((now()-e.dataset.since)/1000));if(!me())return;const idle=now()-act,lim=DB.settings.security.idleMin*MIN;if(idle>lim){void Auth.out('Automatic, inactivity');}else if(idle>lim-MIN&&!warned){warned=true;toast('You will be signed out in 1 minute because of inactivity.',1)}else if(now()-wrote>2*MIN&&idle<2*MIN&&!document.hidden){wrote=now();store.sync();const s=session();if(s){s.last=now();store.save()}}},1000);
// Legacy automatic demo simulation disabled.
// Test interactions now use the Firestore Inbox service.
window.OrionLogin.boot();
