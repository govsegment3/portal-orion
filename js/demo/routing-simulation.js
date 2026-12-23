'use strict';
/* ===== 7. ROUTING ENGINE + LIVE DEMO TRAFFIC ===== */
const load=id=>DB.interactions.filter(o=>o.agentId===id&&['active','queued'].includes(o.status)).length;
let rr=0;function route(o,team){if(!DB.settings.autoRoute)return;const c=DB.users.filter(u=>u.roleId==='agent'&&u.active&&u.presence.s==='Available'&&chOk(o.channel,u)&&(!team||u.teams.includes(team))&&load(u.id)<u.cap);if(!c.length)return;const a=DB.settings.routing==='Round robin'?c[rr++%c.length]:c.sort((x,y)=>load(x.id)-load(y.id)||Math.random()-.5)[0];o.agentId=a.id;o.teamId=a.teams[0];notify(a.id,`New ${chan(o.channel).name} interaction from ${cust(o.customerId).name}`,'#/inbox/'+o.id)}
function incoming(forId){const en=DB.channels.filter(c=>c.enabled&&(!forId||chOk(c.id,U(forId))));if(!en.length)return;const c=en[Math.floor(Math.random()*en.length)],tp=TOPICS[Math.floor(Math.random()*TOPICS.length)],o={id:nid('INT'),channel:c.id,customerId:DB.customers[Math.floor(Math.random()*DB.customers.length)].id,agentId:null,teamId:null,status:'queued',category:'',sub:'',subject:tp[2],tags:[],startedAt:now(),wait:0,aht:0,messages:[{from:'customer',text:tp[4][0],at:now()}],transfers:[],replies:0};DB.interactions.push(o);if(forId){o.agentId=forId;o.teamId=U(forId).teams[0];notify(forId,`New ${c.name} interaction from ${cust(o.customerId).name}`,'#/inbox/'+o.id)}else route(o);return o}
def('simulate','inbox','edit',(_,u)=>incoming(u.id));
const online=id=>DB.sessions.some(s=>s.userId===id&&!s.endedAt&&now()-s.last<30*MIN);
let nextIn=now()+15000;const tabId=rid(8);
function simTick(){if(!DB.settings.liveDemo||document.hidden||!me())return;try{const l=JSON.parse(localStorage.getItem('kanalia_lead')||'null');if(l&&l.id!==tabId&&now()-l.t<7000)return;localStorage.setItem('kanalia_lead',JSON.stringify({id:tabId,t:now()}))}catch(e){}
 store.sync();let ch=false;const mineBefore=DB.interactions.length;
 if(now()>nextIn){nextIn=now()+(18+Math.random()*22)*1000;if(DB.interactions.filter(o=>o.status==='queued').length<9){incoming();ch=true}}
 DB.interactions.slice(-120).forEach(o=>{if(o.status==='queued'&&!o.agentId){if(now()-o.startedAt>4000){route(o);if(o.agentId)ch=true}}const a=o.agentId;if(!a||online(a))return;
  if(o.status==='queued'&&now()-o.startedAt>9000&&U(a)?.presence.s==='Available'){o.status='active';o.acceptedAt=now();o.wait=Math.round((now()-o.startedAt)/1000);o.category||=TOPICS.find(t=>t[2]===o.subject)[0];o.messages.push({from:'agent',by:a,text:DB.templates[0]?.text||'Halo Kak',at:now()});ch=true}
  else if(o.status==='active'&&now()-o.acceptedAt>4*MIN&&Math.random()<.02){o.status='ended';o.endedAt=now();o.aht=Math.round((now()-o.acceptedAt)/1000);o.disposition='Resolved at first contact';o.fcr=true;ch=true}});
 const r=DB.interactions.slice(-120).find(o=>o.status==='active'&&o.replies<4&&chan(o.channel).kind!=='voice'&&o.messages.at(-1).from==='agent'&&online(o.agentId)&&now()-o.messages.at(-1).at>4000);
 if(r){r.messages.push({from:'customer',text:['Baik, terima kasih infonya.','Kira-kira berapa lama prosesnya ya?','Oke, saya tunggu kabarnya.','Sip, sudah jelas. Terima kasih Kak.'][r.replies],at:now()});r.replies++;ch=true}
 if(ch){trim();store.save();softRefresh()}}

