'use strict';
/* ===== 5. PERMISSION ENGINE + SERVICE LAYER =====
   Every read (Q.*) and write (API.*) passes through here, never through the UI alone.
   When moving to production, these functions become calls to a REST backend that repeats the same checks. */
class Denied extends Error{}class Invalid extends Error{}
const SS={get(k){try{return sessionStorage.getItem(k)}catch(e){return SS.m?.[k]}},set(k,v){try{v==null?sessionStorage.removeItem(k):sessionStorage.setItem(k,v)}catch(e){(SS.m??={})[k]=v}}};
let sid=null;const session=()=>sid&&DB.sessions.find(s=>s.id===sid&&!s.endedAt);
const me = () => {
    const s = session();

    const profile =
        window.OrionFirebaseSession?.getProfile();

    if (
        !s ||
        !profile ||
        profile.active !== true ||
        s.userId !== profile.legacyId
    ) {
        return null;
    }

    const u = U(s.userId);

    if (!u) return null;

    Object.assign(u, {
        uid: profile.uid,
        name: profile.name,
        email: profile.email,
        roleId: profile.roleId,
        active: profile.active,
        teams: [...profile.teams],
        depts: [...profile.depts],
        cap: profile.cap,
        channels: [...profile.channels],
        overrides: {}
    });

    return u;
};
const roleOf = u => {
    const empty = {perms:{},scope:{},fields:{}};
    if (!u) return empty;
    const base = ROLE_SEED.find(r => r.id === u.roleId);
    const p = window.OrionFirebaseSession?.getProfile();
    if (!p || p.legacyId !== u.id) return get('roles',u.roleId)||empty;
    if (!base || p.roleId !== u.roleId || !p.roleConfig) return empty;
    const perms = Object.fromEntries(Object.entries(base.perms).map(([m, actions]) => [
        m, actions.filter(a => Array.isArray(p.roleConfig.perms[m]) &&
            p.roleConfig.perms[m].includes(a))
    ]));
    return {...base, perms};
};
const can=(m,a='access',u=me())=>{if(!u||!u.active)return false;const o=u.overrides?.[m+'.'+a];return o?o==='allow':!!roleOf(u).perms[m]?.includes(a)};
const scope=(k,u=me())=>roleOf(u).scope?.[k]||'own';
const chOk=(ch,u)=>!u.channels?.length||u.channels.includes(ch);
const seesInt=(o,u=me())=>{const s=scope('interactions',u);if(s==='none')return false;if(s==='all')return true;if(s==='team')return chOk(o.channel,u)&&(!o.teamId||u.teams.includes(o.teamId));return o.agentId===u.id||(o.status==='queued'&&!o.agentId&&chOk(o.channel,u))};
const seesTck=(t,u=me())=>{const s=scope('tickets',u);if(s==='none')return false;if(s==='all')return true;const own=t.createdBy===u.id||t.assigneeId===u.id;if(s==='dept')return own||u.depts.includes(t.deptId);if(s==='team')return own||u.teams.includes(U(t.createdBy)?.teams[0]);return own};
const audit=(action,target='',detail='',ok=true,byId)=>DB.audit.push({id:'A'+rid(8),at:now(),by:byId||me()?.id||'system',action,target,detail,ok});
const notify=(uid,text,link='')=>DB.notifs.push({id:rid(8),userId:uid,text,link,at:now(),read:false});
const fld=(c,k)=>{const v=c?.[k]||'',m=roleOf(me()).fields?.[k]||'full';return m==='hide'?'Restricted':m==='mask'?(k==='email'?v.replace(/^(.{2}).*(@)/,'$1•••$2'):v.slice(0,5)+'•••'+v.slice(-3)):v||'-'};
const need=(m,a)=>{if(!can(m,a))throw new Denied(`Your role does not allow "${a}" on ${MOD[m]?.name||m}.`)};
const Q={
 ints(){const u=me();if(!can('inbox','view')&&!can('interlog','view')&&!can('monitoring','view'))return[];return DB.interactions.filter(o=>seesInt(o,u))},
 msgs(o){return can('conversation','view')&&(seesInt(o)||can('journey','view'))?o.messages:null},
 tickets(){const u=me();return can('tickets','view')?DB.tickets.filter(t=>seesTck(t,u)):[]},
 agents(){const u=me();if(!can('monitoring','view')&&!can('reports','view'))return[];return DB.users.filter(x=>x.roleId==='agent'&&(scope('interactions')==='all'||x.teams.some(t=>u.teams.includes(t))))},
 tasks(){const u=me(),s=scope('tasks');return can('tasks','view')?DB.tasks.filter(t=>t.ownerId===u.id||t.createdBy===u.id||s==='all'||s==='team'&&U(t.ownerId)?.teams.some(x=>u.teams.includes(x))):[]},
 qa(){const u=me();return DB.qa.filter(q=>can('qa','view')?(U(q.agentId)?.teams||[]).some(t=>u.teams.includes(t)):q.agentId===u.id)},
 approvals(){const u=me();return can('approvals','view')?DB.approvals:DB.approvals.filter(a=>a.by===u.id)}};
const API={};
const def=(name,m,a,fn)=>API[name]=p=>{store.sync();if(!me())throw new Denied('Your session has ended. Sign in again.');if(m&&!can(m,a)){audit('Access denied',name,m+'.'+a,false);store.save();need(m,a)}session().last=now();const r=fn(p||{},me());trim();store.save();return r};
const gi=id=>{const o=get('interactions',id);if(!o||!seesInt(o))throw new Denied('This interaction is outside your data scope.');return o},gt=id=>{const t=get('tickets',id);if(!t||!seesTck(t))throw new Denied('This ticket is outside your data scope.');return t};
const mine=(o,u)=>{if(o.agentId!==u.id)throw new Denied('Only the assigned agent can do this.')};
const req=(v,m)=>{if(!String(v??'').trim())throw new Invalid(m);return String(v).trim()};
const hist=(t,action,detail,by)=>t.history.push({at:now(),by:by||me().id,action,detail});
const sys=(o,text)=>o.messages.push({from:'system',text,at:now()});
/* interactions */
def('accept','inbox','edit',({id},u)=>{const o=gi(id);if(o.status!=='queued')throw new Invalid('This interaction was already accepted.');if(o.agentId&&o.agentId!==u.id)throw new Denied('Assigned to another agent.');const n=DB.interactions.filter(x=>x.agentId===u.id&&x.status==='active').length;if(n>=u.cap)throw new Invalid(`You are at your limit of ${u.cap} active interactions. End or park one first.`);o.agentId=u.id;o.teamId=u.teams[0];o.status='active';o.acceptedAt=now();o.wait=Math.round((now()-o.startedAt)/1000);sys(o,u.name+' accepted this interaction');audit('Interaction accepted',id)});
def('reply','conversation','create',({id,text,file},u)=>{const o=gi(id);mine(o,u);if(!['active','pending'].includes(o.status))throw new Invalid('Accept the interaction before replying.');if(!file)req(text,'Write a message first.');o.status='active';o.messages.push({from:'agent',by:u.id,text:text||'',file,at:now()});audit('Reply sent',id,chan(o.channel).name)});
def('note','inbox','edit',({id,text},u)=>{const o=gi(id);o.messages.push({from:'note',by:u.id,text:req(text,'Write a note first.'),at:now()});audit('Internal note added',id)});
def('categorize','inbox','edit',({id,category,sub,tags})=>{const o=gi(id);if(category!==undefined){o.category=category;o.sub=sub||''}if(tags)o.tags=tags;audit('Interaction categorized',id,[o.category,o.sub,...o.tags].filter(Boolean).join(', '))});
def('park','inbox','edit',({id},u)=>{const o=gi(id);mine(o,u);o.status=o.status==='pending'?'active':'pending';audit('Interaction '+(o.status==='pending'?'set to pending':'resumed'),id)});
def('transfer','inbox','transfer',({id,to,reason},u)=>{const o=gi(id);if(!['queued','active','pending'].includes(o.status))throw new Invalid('This interaction has ended.');req(to,'Choose an agent or team.');req(reason,'Give a reason so the next agent has context.');const[k,v]=to.split(':'),from=o.agentId;if(k==='u'){const a=U(v);if(!a||!chOk(o.channel,a))throw new Invalid('That agent does not handle this channel.');o.agentId=v;o.teamId=a.teams[0];notify(v,`${id} was transferred to you`,'#/inbox/'+id)}else{o.agentId=null;o.teamId=null;route(o,v)}o.status='queued';o.startedAt=now();o.transfers.push({from,to:o.agentId,by:u.id,at:now(),reason});sys(o,`Transferred to ${k==='u'?uname(v):tname(v)}: ${reason}`);audit('Interaction transferred',id,`${uname(from)} to ${k==='u'?uname(v):tname(v)}`)});
def('endInt','inbox','edit',({id,disposition,category,note},u)=>{const o=gi(id);mine(o,u);if(!o.acceptedAt)throw new Invalid('Accept the interaction first.');req(category||o.category,'Choose a category.');req(disposition,'Choose an outcome.');if(disposition==='Ticket created'&&!o.ticketId)throw new Invalid('Create the ticket before ending with this outcome.');if(disposition==='Follow-up scheduled'&&!DB.tasks.some(t=>t.refId===id))throw new Invalid('Schedule the follow-up before ending with this outcome.');if(category)o.category=category;if(note)o.messages.push({from:'note',by:u.id,text:note,at:now()});o.status='ended';o.endedAt=now();o.aht=Math.round((now()-o.acceptedAt)/1000);o.disposition=disposition;o.fcr=disposition==='Resolved at first contact';sys(o,'Interaction ended: '+disposition);audit('Interaction ended',id,disposition)});
def('presence',null,null,({s,userId},u)=>{const t=userId&&userId!==u.id?U(userId):u;if(t!==u){need('monitoring','edit');if(!Q.agents().includes(t))throw new Denied('That agent is outside your teams.');notify(t.id,`${u.name} set your status to ${s}`)}t.presence={s,since:now()};DB.presenceLog.push({userId:t.id,s,at:now()});audit('Status changed',t.name,s)});
/* tickets */
def('newTicket','tickets','create',(p,u)=>{const src=p.interactionId&&gi(p.interactionId),par=p.parentId&&gt(p.parentId);if(src?.ticketId)throw new Invalid('This interaction already has ticket '+src.ticketId+'.');req(p.customerId,'Choose a customer.');const t={id:nid('TCK'),subject:req(p.subject,'Enter a subject.'),desc:req(p.desc,'Describe the issue.'),customerId:p.customerId,interactionId:src?.id||null,category:p.category,sub:'',priority:p.priority,status:'Open',deptId:req(p.deptId,'Choose a department.'),assigneeId:null,createdBy:u.id,createdAt:now(),dueAt:now()+DB.settings.slaHours[p.priority]*HR,resolution:'',verified:null,parentId:par?.id||null,remarks:[],docs:[],history:[],escalations:[]};DB.tickets.push(t);hist(t,'Created',src?'Ticket opened from '+src.id:par?'Child of '+par.id:'Opened manually');if(src){src.ticketId=t.id;sys(src,'Ticket '+t.id+' created')}if(par)hist(par,'Child added',t.id);DB.users.filter(x=>x.active&&x.depts.includes(t.deptId)).forEach(x=>notify(x.id,`${t.id} entered ${dname(t.deptId)}: ${t.subject}`,'#/tickets/'+t.id));audit('Ticket created',t.id,dname(t.deptId));return t});
def('editTicket','tickets','edit',({id,subject,desc,priority,category})=>{const t=gt(id);if(t.status==='Closed')throw new Invalid('Closed tickets cannot be edited. Reopen the ticket first.');const ch=[];if(priority!==t.priority){ch.push(`Priority ${t.priority} to ${priority}`);t.priority=priority;t.dueAt=t.createdAt+DB.settings.slaHours[priority]*HR}if(subject!==t.subject){t.subject=req(subject,'Enter a subject.');ch.push('Subject')}if(desc!==t.desc){t.desc=desc;ch.push('Description')}if(category!==t.category){t.category=category;ch.push('Category')}if(ch.length){hist(t,'Edited',ch.join(', '));audit('Ticket edited',id,ch.join(', '))}});
const nextSt=(t,u=me())=>can('tickets','edit')?(DB.settings.wf.transitions[t.status]||[]).filter(s=>DB.settings.wf.roles[s]?.includes(u.roleId)):[];
const canVerify=(t,u=me())=>t.status==='Resolved'&&!t.verified&&t.assigneeId!==u.id&&(can('tickets','approve')||t.createdBy===u.id);
const setSt=(t,s,detail)=>{const from=t.status;t.status=s;hist(t,['Resolved','Closed','Reopened'].includes(s)?s:'Status',`${from} to ${s}${detail?': '+detail:''}`);audit('Ticket status changed',t.id,`${from} to ${s}`);new Set([t.createdBy,t.assigneeId]).forEach(x=>x&&x!==me().id&&notify(x,`${t.id} is now ${s}`,'#/tickets/'+t.id))};
def('ticketStatus','tickets','edit',({id,status,resolution,reason},u)=>{const t=gt(id);if(!nextSt(t).includes(status))throw new Denied(`Workflow rules do not let your role move this ticket from ${t.status} to ${status}.`);
 if(status==='Escalated')throw new Invalid('Use Escalate to choose the receiving department.');if(status==='Assigned'&&!t.assigneeId)throw new Invalid('Use Assign to choose who will handle it.');
 if(status==='Resolved'){t.resolution=req(resolution,'Describe the resolution.');t.resolvedAt=now();t.verified=null;if(!t.assigneeId)t.assigneeId=u.id}
 if(status==='Closed'){if(!t.resolution)throw new Invalid('Add a resolution before closing.');if(DB.settings.requireVerify&&!t.verified)throw new Invalid('The outcome must be verified by the ticket creator or a supervisor before closing.');const k=DB.tickets.filter(x=>x.parentId===id&&x.status!=='Closed');if(DB.settings.requireChildren&&k.length)throw new Invalid('Close the child tickets first: '+k.map(x=>x.id).join(', '));t.closedAt=now()}
 if(status==='Reopened'){t.closedAt=t.resolvedAt=t.verified=null}if(status==='On Progress'&&!t.assigneeId)t.assigneeId=u.id;setSt(t,status,reason)});
def('assignTicket','tickets','assign',({id,assigneeId,deptId})=>{const t=gt(id),a=U(assigneeId);if(['Closed','Resolved'].includes(t.status))throw new Invalid('Reopen the ticket before assigning it.');if(!a||!a.depts.includes(deptId||t.deptId))throw new Invalid('Choose a member of the selected department.');if(deptId)t.deptId=deptId;t.assigneeId=a.id;hist(t,'Assigned','To '+a.name+', '+dname(t.deptId));if(['Open','Escalated','Reopened'].includes(t.status))t.status='Assigned';notify(a.id,`${id} was assigned to you`,'#/tickets/'+id);audit('Ticket assigned',id,a.name)});
def('escalate','tickets','transfer',({id,deptId,reason},u)=>{const t=gt(id);if(!nextSt(t).includes('Escalated'))throw new Denied(`A ticket that is ${t.status} cannot be escalated by your role.`);req(deptId,'Choose a department.');if(deptId===t.deptId)throw new Invalid('Choose a different department.');req(reason,'Give a reason for the escalation.');t.escalations.push({from:t.deptId,to:deptId,by:u.id,at:now(),reason});const f=t.deptId;t.deptId=deptId;t.assigneeId=null;t.status='Escalated';hist(t,'Escalated',`${dname(f)} to ${dname(deptId)}: ${reason}`);DB.users.filter(x=>x.active&&(x.depts.includes(deptId)||x.roleId==='supervisor')).forEach(x=>notify(x.id,`${id} escalated to ${dname(deptId)}`,'#/tickets/'+id));audit('Ticket escalated',id,dname(deptId))});
def('verify',null,null,({id,ok,note},u)=>{const t=gt(id);if(!canVerify(t))throw new Denied('Only the ticket creator or a supervisor can verify a resolved ticket.');if(ok){t.verified={by:u.id,at:now()};hist(t,'Verified',note||'Outcome confirmed');notify(t.assigneeId,`${id} was verified and can be closed`,'#/tickets/'+id);audit('Ticket verified',id)}else{req(note,'Explain what is still wrong.');t.resolvedAt=null;setSt(t,'Reopened',note)}});
def('remark','tickets','edit',({id,type,text},u)=>{const t=gt(id);t.remarks.push({type,by:u.id,at:now(),text:req(text,'Write something first.')});hist(t,type+' added','');audit('Ticket '+type.toLowerCase()+' added',id)});
def('addDoc','tickets','edit',({id,doc},u)=>{const t=gt(id);t.docs.push({...doc,by:u.id,at:now()});hist(t,'Document uploaded',doc.name);audit('Document uploaded',id,doc.name)});
def('linkTicket','tickets','edit',({id,parentId})=>{const t=gt(id);if(!parentId){hist(t,'Unlinked','From '+t.parentId);t.parentId=null;return}const p=gt(parentId);if(p.id===id)throw new Invalid('A ticket cannot be its own parent.');if(p.parentId)throw new Invalid(p.id+' is itself a child ticket. Choose a top-level ticket.');if(DB.tickets.some(x=>x.parentId===id))throw new Invalid('This ticket already has child tickets.');t.parentId=p.id;hist(t,'Linked','Child of '+p.id);hist(p,'Child added',id);audit('Ticket linked',id,'Child of '+p.id)});
/* tasks, customers, contacts, QA, approvals, chat */
def('saveTask','tasks','create',(p,u)=>{const owner=p.ownerId||u.id;if(owner!==u.id)need('tasks','assign');const t={id:nid('TSK'),title:req(p.title,'Enter a title.'),ownerId:owner,refId:p.refId||'',customerId:p.customerId||'',dueAt:+new Date(req(p.dueAt,'Choose a due time.')),priority:p.priority||'Medium',status:'Open',createdBy:u.id,createdAt:now(),notes:p.notes||''};DB.tasks.push(t);if(owner!==u.id)notify(owner,'New task: '+t.title,'#/tasks');audit('Task created',t.id,t.title)});
def('toggleTask','tasks','edit',({id})=>{const t=Q.tasks().find(x=>x.id===id);if(!t)throw new Denied('This task is outside your scope.');t.status=t.status==='Done'?'Open':'Done';audit('Task '+t.status.toLowerCase(),id)});
def('saveCustomer',null,null,p=>{need('customers',p.id?'edit':'create');req(p.name,'Enter a name.');let c=p.id?cust(p.id):{id:nid('CUS'),since:now()};const F0=roleOf(me()).fields;['name','phone','email','address','city','segment','notes'].forEach(k=>{if(p[k]!==undefined&&(F0[k]||'full')==='full')c[k]=p[k]});if(!p.id)DB.customers.push(c);audit(p.id?'Customer updated':'Customer created',c.id,c.name);return c});
def('saveContact',null,null,p=>{need('contacts',p.id?'edit':'create');req(p.name,'Enter a name.');let c=p.id&&get('contacts',p.id);if(!c){c={id:nid('CON'),source:p.source||'Manual'};DB.contacts.push(c)}Object.assign(c,{name:p.name,phone:p.phone,email:p.email,group:p.group,optIn:!!p.optIn});audit('Contact saved',c.id,c.name)});
def('delContact','contacts','delete',({id})=>{DB.contacts=DB.contacts.filter(c=>c.id!==id);audit('Contact deleted',id)});
def('saveQA','qa','create',({interactionId,scores,notes},u)=>{const o=gi(interactionId);if(DB.qa.some(q=>q.interactionId===interactionId))throw new Invalid('This interaction has already been evaluated.');DB.qaCriteria.forEach(c=>{const v=+scores[c.id];if(!(v>=0&&v<=100))throw new Invalid('Score every criterion from 0 to 100.')});const q={id:nid('QA'),interactionId,agentId:o.agentId,by:u.id,at:now(),scores,notes,total:Math.round(DB.qaCriteria.reduce((x,c)=>x+scores[c.id]*c.weight/100,0))};DB.qa.push(q);notify(o.agentId,`New QA score: ${q.total} for ${interactionId}`,'#/profile');audit('QA evaluation saved',q.id,uname(o.agentId)+' '+q.total)});
def('delQA','qa','delete',({id})=>{if(!Q.qa().some(q=>q.id===id))throw new Denied('Outside your teams.');DB.qa=DB.qa.filter(q=>q.id!==id);audit('QA evaluation deleted',id)});
def('newRequest','approvals','create',(p,u)=>{const t=p.ticketId&&gt(p.ticketId);if(p.type==='Ticket reopen'&&t?.status!=='Closed')throw new Invalid('Only closed tickets need a reopen request.');const d={};if(p.type==='SLA extension'&&!((d.hours=+p.value)>0))throw new Invalid('Enter the extra hours.');if(p.type==='Compensation'&&!((d.amount=+p.value)>0))throw new Invalid('Enter the amount.');const r={id:nid('REQ'),type:p.type,ticketId:t?.id||null,by:u.id,reason:req(p.reason,'Explain why this is needed.'),data:d,at:now(),status:'Pending',steps:[]};DB.approvals.push(r);DB.users.filter(x=>can('approvals','approve',x)&&x.id!==u.id).forEach(x=>notify(x.id,`${u.name} requests: ${p.type}`,'#/approvals'));audit('Request submitted',r.id,p.type)});
const levels=r=>DB.settings.approvals.find(a=>a.type===r.type)?.levels||['supervisor'];
const canDecide=(r,u=me())=>r.status==='Pending'&&can('approvals','approve')&&r.by!==u.id&&levels(r)[r.steps.length]===u.roleId&&!r.steps.some(s=>s.by===u.id);
def('decide','approvals','approve',({id,ok,note},u)=>{const r=get('approvals',id);if(!canDecide(r))throw new Denied(r.by===u.id?'You cannot approve your own request.':'Another approver must complete this step.');if(!ok)req(note,'Give a reason for rejecting.');r.steps.push({by:u.id,at:now(),ok,note});if(!ok)r.status='Rejected';else if(r.steps.length>=levels(r).length)r.status='Approved';
 const t=r.ticketId&&get('tickets',r.ticketId);if(r.status==='Approved'&&t){if(r.type==='SLA extension'){t.dueAt=Math.max(t.dueAt,now())+r.data.hours*HR;hist(t,'SLA extended',`${r.data.hours} h, ${r.id}`)}if(r.type==='Compensation')hist(t,'Compensation approved',`Rp ${F.n(r.data.amount)}, ${r.id}`);if(r.type==='Ticket reopen'&&t.status==='Closed'){t.status='Reopened';t.closedAt=t.resolvedAt=t.verified=null;hist(t,'Reopened','Approved in '+r.id)}}
 notify(r.by,`${r.type} ${id}: ${r.status==='Pending'?'first approval given':r.status.toLowerCase()}`,t?'#/tickets/'+t.id:'');audit(ok?'Request approved':'Request rejected',id,r.type)});
def('chatSend','chat','create',({room,text},u)=>{const r=get('rooms',room);if(!r?.members.includes(u.id))throw new Denied('You are not in this conversation.');DB.chat.push({room,by:u.id,at:now(),text:req(text,'Write a message first.')});r.members.filter(m=>m!==u.id).forEach(m=>{if(!DB.notifs.some(n=>n.userId===m&&!n.read&&n.link==='#/chat/'+room))notify(m,`New message in ${r.dm?u.name:r.name}`,'#/chat/'+room)})});
def('openDM','chat','create',({userId},u)=>{let r=DB.rooms.find(r=>r.dm&&r.members.includes(u.id)&&r.members.includes(userId));if(!r){r={id:'dm'+rid(5),dm:true,name:'',members:[u.id,userId]};DB.rooms.push(r)}return r});
def('saveReport','reports','create',(p,u)=>{DB.savedReports.push({id:rid(),name:req(p.name,'Name the report.'),type:p.type,f:p.f,by:u.id,at:now()});audit('Report saved',p.name)});
def('delReport','reports','delete',({id})=>{DB.savedReports=DB.savedReports.filter(r=>r.id!==id);audit('Saved report deleted',id)});
def('logExport',null,null,({mod,name,rows})=>{need(mod,'export');audit('Data exported',name,rows+' rows, CSV')});
def('readNotifs',null,null,({id},u)=>DB.notifs.forEach(n=>{if(n.userId===u.id&&(!id||n.id===id))n.read=true}));
/* administration */
const pwErr=p=>{const s=DB.settings.security;return p.length<s.minLen?`Use at least ${s.minLen} characters.`:s.upper&&!/[A-Z]/.test(p)?'Add an uppercase letter.':s.number&&!/\d/.test(p)?'Add a number.':s.symbol&&!/[^\w\s]/.test(p)?'Add a symbol.':''};
const setPw=(u,p)=>{const e=pwErr(p);if(e)throw new Invalid(e);u.salt=rid(12);u.pw=sha(u.salt+p);u.failed=0;u.lockedUntil=0};
const lastAdmin=u=>can('roles','configure',u)&&DB.users.filter(x=>x.active&&can('roles','configure',x)).length===1;
def('saveUser',null,null,p=>{need('users',p.id?'edit':'create');const em=req(p.email,'Enter an email.').toLowerCase();req(p.name,'Enter a name.');if(!/^\S+@\S+\.\S+$/.test(em))throw new Invalid('Enter a valid email address.');if(DB.users.some(x=>x.email===em&&x.id!==p.id))throw new Invalid('Another user already has this email.');let u=p.id&&U(p.id);if(!u){u={id:'u'+(++DB.seq.U),active:true,twoFA:false,presence:{s:'Offline',since:now()},overrides:{},failed:0,lockedUntil:0,cap:5,createdAt:now(),phone:''};setPw(u,p.password||'');DB.users.push(u)}else{if(p.roleId!==u.roleId&&lastAdmin(u))throw new Invalid('This is the last administrator. Give another user that role first.');if(p.password)setPw(u,p.password)}Object.assign(u,{name:p.name,email:em,roleId:p.roleId,depts:p.depts||[],teams:p.teams||[],channels:p.channels||[],cap:Math.max(1,+p.cap||5)});audit(p.id?'User updated':'User created',u.name,roleOf(u).name)});
def('toggleUser','users','edit',({id},u)=>{const x=U(id);if(id===u.id)throw new Invalid('You cannot deactivate your own account.');if(x.active&&lastAdmin(x))throw new Invalid('This is the last administrator.');x.active=!x.active;x.lockedUntil=0;x.failed=0;if(!x.active)DB.sessions.forEach(s=>{if(s.userId===id)s.endedAt??=now()});audit(x.active?'User reactivated':'User deactivated',x.name)});
def('override','users','configure',({id,overrides},u)=>{if(id===u.id)throw new Invalid('Another administrator must change your own exceptions.');U(id).overrides=overrides;audit('User permission exceptions changed',U(id).name,Object.entries(overrides).map(([k,v])=>v+' '+k).join(', ')||'None')});
def('savePerm','roles','configure',({roleId,mod,act,on},u)=>{const r=get('roles',roleId);if(roleId===u.roleId&&mod==='roles'&&!on)throw new Invalid('This would lock you out of role management.');const s=new Set(r.perms[mod]||[]);on?s.add(act):s.delete(act);r.perms[mod]=[...s];audit('Role permission changed',r.name,`${mod}.${act} ${on?'allowed':'removed'}`)});
def('saveScope','roles','configure',({roleId,kind,key,value})=>{const r=get('roles',roleId);(r[kind]??={})[key]=value;audit('Role data access changed',r.name,`${key}: ${value}`)});
def('newRole','roles','create',({name,desc,from})=>{const b=get('roles',from);const r={id:'role_'+rid(5),name:req(name,'Name the role.'),desc,sys:false,perms:JSON.parse(JSON.stringify(b.perms)),scope:{...b.scope},fields:{...b.fields}};DB.roles.push(r);Object.values(DB.settings.wf.roles).forEach(a=>{if(a.includes(from))a.push(r.id)});audit('Role created',name,'Copied from '+b.name);return r});
def('delRole','roles','delete',({id})=>{const r=get('roles',id);if(r.sys)throw new Invalid('Built-in roles cannot be deleted.');if(DB.users.some(u=>u.roleId===id))throw new Invalid('Move users to another role first.');DB.roles=DB.roles.filter(x=>x.id!==id);audit('Role deleted',r.name)});
def('saveUnit',null,null,({kind,id,name,leadId})=>{need('departments',id?'edit':'create');req(name,'Enter a name.');let r=id&&get(kind,id);if(!r){r={id:rid()};DB[kind].push(r)}r.name=name;if(kind==='teams')r.leadId=leadId;audit((kind==='teams'?'Team':'Department')+' saved',name)});
def('delUnit','departments','delete',({kind,id})=>{const k=kind==='teams'?'teams':'depts';if(DB.users.some(u=>u[k].includes(id))||kind==='departments'&&DB.tickets.some(t=>t.deptId===id))throw new Invalid('Move its members and tickets first.');audit('Unit deleted',get(kind,id).name);DB[kind]=DB[kind].filter(x=>x.id!==id)});
def('saveChannel',null,null,p=>{need('channels',p.id?'configure':'create');let c=p.id&&get('channels',p.id);if(!c){c={id:'ch_'+rid(5),icon:'plug',kind:'custom',enabled:true,health:'Not tested',latency:0,lastSync:null};DB.channels.push(c)}Object.assign(c,{name:req(p.name,'Enter a name.'),account:p.account,slaSec:Math.max(1,+p.slaSec||60)});audit('Channel configured',c.name)});
def('toggleChannel','channels','configure',({id})=>{const c=get('channels',id);c.enabled=!c.enabled;audit('Channel '+(c.enabled?'enabled':'disabled'),c.name)});
def('testChannel','channels','configure',({id})=>{const c=get('channels',id);c.health='Connected';c.latency=60+Math.floor(Math.random()*150);c.lastSync=now();audit('Channel connection tested',c.name,'Simulated')});
def('saveSettings',null,null,({mod,patch,label})=>{need(mod,'configure');const allow={general:['org','hours','lang','slTarget','qaTarget'],service:['autoRoute','routing','slaHours','chSla'],settings:['liveDemo','requireVerify','requireChildren','wf','approvals'],security:['security']}[mod]||[];Object.entries(patch).forEach(([k,v])=>{if(!allow.includes(k))throw new Denied('That setting belongs to another module.');if(k==='chSla')Object.entries(v).forEach(([c,s])=>{if(get('channels',c))get('channels',c).slaSec=Math.max(1,+s||1)});else DB.settings[k]=v});audit(label||'Settings updated',mod,Object.keys(patch).join(', '))});
def('saveMaster','master','configure',({key,value})=>{if(!['categories','tags','aux','templates','qaCriteria'].includes(key))throw new Denied('Unknown list.');DB[key]=value;audit('Master data updated',key)});
def('newKey','api','create',({name,scope:s},u)=>{const k='kn_demo_'+rid(28);DB.apiKeys.push({id:rid(),name:req(name,'Name the key.'),prefix:k.slice(0,12),hash:sha(k),scopes:[s],createdAt:now(),by:u.id,active:true});audit('API key created',name,s);return k});
def('revokeKey','api','delete',({id})=>{const k=get('apiKeys',id);k.active=false;audit('API key revoked',k.name)});
def('saveHook','api','configure',({url,event})=>{if(!/^https:\/\//.test(url||''))throw new Invalid('Enter an address that starts with https://');DB.webhooks.push({id:rid(),url,event,active:true});audit('Webhook added',event,url)});
def('delHook','api','delete',({id})=>{DB.webhooks=DB.webhooks.filter(w=>w.id!==id);audit('Webhook removed',id)});
def('revokeSession','security','configure',({id})=>{const s=DB.sessions.find(s=>s.id===id);s.endedAt=now();audit('Session ended by administrator',uname(s.userId))});
def('changePw',null,null,({old,pw,pw2},u)=>{if(sha(u.salt+old)!==u.pw)throw new Invalid('The current password is not correct.');if(pw!==pw2)throw new Invalid('The new passwords do not match.');setPw(u,pw);audit('Password changed',u.name)});
def('toggle2fa',null,null,(_,u)=>{if(u.twoFA&&DB.settings.security.req2fa.includes(u.roleId))throw new Invalid('Your role requires two-factor authentication.');u.twoFA=!u.twoFA;audit('Two-factor authentication '+(u.twoFA?'enabled':'disabled'),u.name)});

