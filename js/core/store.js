'use strict';
/* ===== 4. STORE (localStorage, synced between tabs) ===== */
const KEY='kanalia_db_v1',RK='kanalia_rev';let DB,memOnly=false;
const store={load(){try{const s=localStorage.getItem(KEY);if(s){const d=JSON.parse(s);if(d&&d.v===1)return d}}catch(e){}return null},
 save(){DB.rev++;try{localStorage.setItem(KEY,JSON.stringify(DB));localStorage.setItem(RK,DB.rev);memOnly=false}catch(e){if(!memOnly){memOnly=true;toast('Browser storage is full or blocked. Changes last until you close this tab.',1)}}},
 sync(){if(memOnly)return;try{const r=+localStorage.getItem(RK);if(r&&r!==DB.rev){const d=store.load();if(d)DB=d}}catch(e){}}};
const trim=()=>{if(DB.audit.length>1500)DB.audit=DB.audit.slice(-1200);if(DB.notifs.length>400)DB.notifs=DB.notifs.slice(-300);if(DB.presenceLog.length>1500)DB.presenceLog=DB.presenceLog.slice(-1000);if(DB.logins.length>800)DB.logins=DB.logins.slice(-600);if(DB.interactions.length>1800)DB.interactions=DB.interactions.slice(-1600)};
const nid=k=>k+'-'+(++DB.seq[k]);
const get=(col,id)=>DB[col].find(x=>x.id===id),U=id=>get('users',id),uname=id=>id==='system'||!id?'System':U(id)?.name||'Former user',dname=id=>get('departments',id)?.name||'-',tname=id=>get('teams',id)?.name||'-',cust=id=>get('customers',id)||{name:'Unknown customer',id:''},chan=id=>get('channels',id)||{name:id,icon:'plug',slaSec:60,kind:'custom'};

