'use strict';
/* ===== 6. AUTHENTICATION ===== */
const device=()=>{const a=navigator.userAgent;return(/Edg/.test(a)?'Edge':/Firefox/.test(a)?'Firefox':/Chrome/.test(a)?'Chrome':/Safari/.test(a)?'Safari':'Browser')+' on '+(/Android/.test(a)?'Android':/iPhone|iPad/.test(a)?'iOS':/Win/.test(a)?'Windows':/Mac/.test(a)?'macOS':'Linux')};
let pend=null;const mkOtp=(userId,kind)=>{const a=new Uint32Array(1);crypto.getRandomValues(a);pend={userId,kind,code:String(a[0]%1000000).padStart(6,'0'),exp:now()+5*MIN,tries:0}};
const Auth={
 login(email,pw){store.sync();email=email.trim().toLowerCase();const u=DB.users.find(x=>x.email===email),s=DB.settings.security,L=(ok,note)=>{DB.logins.push({at:now(),userId:u?.id,email,ok,note,device:device()});store.save()};
  if(u&&u.lockedUntil>now()){L(false,'Account locked');throw new Invalid(`Too many attempts. Try again in ${Math.ceil((u.lockedUntil-now())/MIN)} minutes.`)}
  if(!u||sha(u.salt+pw)!==u.pw){if(u&&++u.failed>=s.lockAfter){u.lockedUntil=now()+s.lockMin*MIN;u.failed=0;DB.users.filter(x=>can('security','view',x)).forEach(x=>notify(x.id,`${email} was locked after repeated failed sign-ins`,'#/security'))}L(false,'Wrong email or password');throw new Invalid('Email or password is not correct.')}
  if(!u.active){L(false,'Account inactive');throw new Invalid('This account is inactive. Contact your administrator.')}
  u.failed=0;if(u.twoFA||s.req2fa.includes(u.roleId)){store.save();mkOtp(u.id,'login');return'otp'}Auth.start(u);return'ok'},
 otp(code){if(!pend||pend.exp<now())throw new Invalid('This code has expired. Go back and request a new one.');if(++pend.tries>5){pend=null;throw new Invalid('Too many attempts. Start again.')}if(code.trim()!==pend.code)throw new Invalid('That code is not correct.');const p=pend;if(p.kind==='login'){pend=null;Auth.start(U(p.userId))}else pend.ok=true},
 forgot(email){const u=DB.users.find(x=>x.email===email.trim().toLowerCase()&&x.active);mkOtp(u?.id||null,'reset')},
 reset(pw,pw2){if(!pend?.ok||!pend.userId)throw new Invalid('Request a new code first.');if(pw!==pw2)throw new Invalid('The passwords do not match.');setPw(U(pend.userId),pw);audit('Password reset',U(pend.userId).name,'',true,pend.userId);DB.sessions.forEach(s=>{if(s.userId===pend.userId)s.endedAt??=now()});pend=null;store.save()},
 start(u){sid=rid(20);DB.sessions=DB.sessions.filter(s=>!s.endedAt&&now()-s.last<DAY).concat({id:sid,userId:u.id,at:now(),last:now(),device:device()});SS.set('kn_sid',sid);u.lastLogin=now();if(u.roleId==='agent'&&u.presence.s==='Offline')u.presence={s:'Available',since:now()};if(u.roleId==='agent')DB.presenceLog.push({userId:u.id,s:'Signed in',at:now()});DB.logins.push({at:now(),userId:u.id,email:u.email,ok:true,note:'Signed in',device:device()});audit('Signed in',u.name,device(),true,u.id);store.save()},
 out(why){const s=session(),u=me();if(s){if(u?.roleId==='agent'){u.presence={s:'Offline',since:now()};DB.presenceLog.push({userId:u.id,s:'Signed out',at:now()})}audit('Signed out',u?.name||'',why||'');s.endedAt=now();store.save()}sid=null;SS.set('kn_sid',null)}};

