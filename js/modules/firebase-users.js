"use strict";
(() => {
    let state=null, busy=false;
    const fb=()=>window.OrionFirebase;
    const allowed=a=>me()?.roleId==="admin" && can("users",a);
    const current=r=>state===r && r.uid===fb().auth.currentUser?.uid && sid===r.sid && allowed("view");
    const read=async name=>(await fb().db.collection(name).get({source:"server"})).docs.map(d=>({...d.data(),docId:d.id}));
    const refresh=()=>{state=null;render();};
    async function load(r){
        try{
            const [staff,profiles,roles,teams,depts,channels]=await Promise.all(
                ["staff","users","roles","teams","departments","channels"].map(read));
            if(!current(r))return;
            const byStaff=new Map();
            for(const profile of profiles){
                if(byStaff.has(profile.legacyId))throw Error("Duplicate staff mapping: "+profile.legacyId);
                byStaff.set(profile.legacyId,profile);
            }
            Object.assign(r,{staff,profiles,byStaff,roles,teams,depts,channels,status:"ready"});
        }catch(e){if(current(r)){r.status="error";r.error=e.message;}}
        if(current(r)&&parse().p==="users")render();
    }
    ACT.refreshCloudUsers=()=>{if(allowed("view"))refresh();};
    V.users=()=>{
        if(!allowed("view"))return ph("Users","Access denied.");
        if(!state||state.uid!==fb().auth.currentUser?.uid||state.sid!==sid){
            state={uid:fb().auth.currentUser?.uid,sid,status:"loading"};
            void load(state);
        }
        const r=state;
        const heading=ph("Users","Manage staff and CRM access in Cloud Firestore.",
            btn("Refresh","refreshCloudUsers",{},"x")+
            (r.status==="ready"&&allowed("create")&&allowed("assign")?btn("New user","cloudUserM",{},"p","plus"):""));
        if(r.status==="loading")return heading+'<div class="inf">Loading users...</div>';
        if(r.status==="error")return heading+'<div class="err">'+esc(r.error)+'</div>';
        const f=S.f.cloudUsers||{};
        const units=(a,docs)=>(a||[]).map(id=>docs.find(x=>x.docId===id)?.name||id).join(", ");
        const rows=r.staff.filter(u=>has(f.q,u.name,u.docId,r.byStaff.get(u.docId)?.email||"")&&
            (!f.rl||u.roleId===f.rl)&&(!f.st||String(+u.active)===f.st));
        return heading+kpis([["Total staff",r.staff.length],["Active staff",r.staff.filter(s=>s.active).length],
            ["Linked login",r.staff.filter(s=>r.byStaff.has(s.docId)).length]])+
            filters("cloudUsers",[{t:"search",n:"q",l:"Search user"},{n:"rl",l:"All roles",o:r.roles.map(x=>[x.docId,x.name])},
                {n:"st",l:"All statuses",o:[["1","Active"],["0","Inactive"]]}])+
            table("cloud_users",[
                {k:"name",l:"User",h:u=>'<b>'+esc(u.name)+'</b><div class="mut sm">'+esc(u.docId)+'</div>'},
                {k:"roleId",l:"Role",h:u=>esc(r.roles.find(x=>x.docId===u.roleId)?.name||u.roleId)},
                {k:"unit",l:"Team / department",h:u=>esc([units(u.teams,r.teams),units(u.depts,r.depts)].filter(Boolean).join(", ")||"-")},
                {k:"cap",l:"Capacity"},{k:"active",l:"Status",h:u=>bdg(u.active?"Active":"Inactive",u.active?"good":"")},
                {k:"login",l:"Login",h:u=>esc(r.byStaff.get(u.docId)?.email||"Not provisioned")},
                {k:"actions",l:"Actions",h:u=>{
                    if(u.roleId==="admin")return '<span class="mut sm">Protected</span>';
                    const linked=r.byStaff.has(u.docId);
                    return (linked&&allowed("edit")?btn("Edit","cloudUserM",{id:u.docId},"x"):"")+
                        (!linked&&!u.active&&allowed("create")&&allowed("assign")?btn("Provision login","cloudUserM",{id:u.docId},"x"):"")+
                        (linked&&allowed("configure")?btn("Reset password","cloudUserReset",{id:u.docId},"x"):"");
                }}],rows,{sort:"name",dir:1,empty:"No users match"});
    };
    ACT.cloudUserM=d=>{
        const r=state;if(!r||r.status!=="ready"||!current(r)||busy)return;
        const s=d.id?r.staff.find(x=>x.docId===d.id):null;
        if(d.id&&!s||s?.roleId==="admin")return;
        const linked=s&&r.byStaff.get(s.docId), creating=!linked;
        if(!allowed(creating?"create":"edit")||(creating&&!allowed("assign"))||(!linked&&s?.active))return;
        const canAssign=allowed("assign"), options=a=>a.map(x=>[x.docId,x.name]);
        const fields=[{n:"name",l:"Full name",v:s?.name||"",req:1,w:1,at:'maxlength="120"'}];
        if(creating)fields.push({n:"email",l:"Login email",t:"email",req:1,w:1});
        if(canAssign)fields.push({n:"roleId",l:"Role",t:"select",req:1,v:s?.roleId||"agent",
            o:options(r.roles.filter(x=>["agent","backroom","supervisor"].includes(x.docId)))},
            {n:"teams",l:"Teams",t:"checks",w:1,v:s?.teams||[],o:options(r.teams)},
            {n:"depts",l:"Departments",t:"checks",w:1,v:s?.depts||[],o:options(r.depts)},
            {n:"channels",l:"Channels (none selected = unrestricted)",t:"checks",w:1,v:s?.channels||[],o:options(r.channels)});
        fields.push({n:"cap",l:"Interaction capacity",t:"number",v:s?.cap||5,req:1,at:'min="1" max="50" step="1"'},
            {n:"active",l:"CRM access",t:"select",v:s?.active||creating?"true":"false",o:[["true","Active"],["false","Inactive"]],req:1});
        formModal(creating?(s?"Provision login":"New user"):"Edit user","cloudUserSave",fields,
            {d:{id:s?.docId||""},sub:creating?"Creates a Firebase login and sends a password reset email.":"Email: "+linked.email,save:creating?"Create login":"Save changes"});
    };
    function guard(r,action){
        if(!r||!current(r)||!allowed(action))throw Error("Your session or permission changed. Sign in again.");
    }
    async function createLogin(email){
        const temp=firebase.initializeApp(fb().app.options,"orion-user-"+crypto.randomUUID());
        try{
            const a=temp.auth();
            await a.setPersistence(firebase.auth.Auth.Persistence.NONE);
            const pw=Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,"0")).join("")+"Aa1!";
            return (await a.createUserWithEmailAndPassword(email,pw)).user.uid;
        }finally{
            try{await temp.auth().signOut();}catch(e){console.warn("Secondary sign-out",e.code);}
            try{await temp.delete();}catch(e){console.warn("Secondary app cleanup",e.code);}
        }
    }
    FORMS.cloudUserSave=async(p,d,f)=>{
        if(busy)return;
        const r=state, s=d.id?r?.staff.find(x=>x.docId===d.id):null;
        const linked=s&&r?.byStaff.get(s.docId), creating=!linked;
        const action=creating?"create":"edit", button=f.querySelector("button.btn.p");
        busy=true;if(button)button.disabled=true;
        let authCreated=false, committed=false;
        try{
            guard(r,action);
            if(d.id&&!s||s?.roleId==="admin"||(!linked&&s?.active))throw Error("Staff cannot be changed.");
            const assign=allowed("assign");
            if(creating&&!assign)throw Error("Assign permission is required.");
            const name=String(p.name||"").trim(), email=creating?String(p.email||"").trim().toLowerCase():linked.email;
            const cap=Number(p.cap), roleId=assign?p.roleId:s.roleId;
            if(!name||name.length>120||!/^\S+@\S+\.\S+$/.test(email)||email.length>254||
                !Number.isInteger(cap)||cap<1||cap>50||!["agent","backroom","supervisor"].includes(roleId))
                throw Error("Check name, email, role and capacity.");
            const choices=(key,docs)=>{const a=assign?(p[key]||[]):(s[key]||[]);
                if(a.length>30||a.some(id=>!docs.some(x=>x.docId===id)))throw Error("Invalid "+key);
                return [...new Set(a)];};
            const teams=choices("teams",r.teams),depts=choices("depts",r.depts),channels=choices("channels",r.channels);
            if(p.active!=="true"&&p.active!=="false")throw Error("Invalid access status.");
            const active=p.active==="true",db=fb().db;
            const id=s?.docId||"USR-"+db.collection("staff").doc().id;
            const profile={legacyId:id,name,email,roleId,active,teams,depts};
            const staff={id,name,roleId,active,teams,depts,channels,cap};
            const fresh=await read("users");guard(r,action);
            if(fresh.some(x=>(x.legacyId===id||String(x.email).toLowerCase()===email.toLowerCase())&&x.docId!==linked?.docId))
                throw Error("Email or staff already linked. Refresh and check.");
            const uid=linked?.docId||await createLogin(email);
            authCreated=creating;
            guard(r,action);
            const sr=db.collection("staff").doc(id),pr=db.collection("users").doc(uid),lr=db.collection("userLinks").doc(id);
            await db.runTransaction(async tr=>{
                const oldStaff=await tr.get(sr),oldProfile=await tr.get(pr),link=await tr.get(lr);
                if(link.exists&&link.data().uid!==uid)throw Error("Staff already linked.");
                if(creating?(oldProfile.exists||(oldStaff.exists&&(!s||oldStaff.data().active))):(!oldProfile.exists||oldProfile.data().legacyId!==id))
                    throw Error("Record changed. Refresh and try again.");
                if(s&&oldStaff.exists&&JSON.stringify(oldStaff.data().roleId)!==JSON.stringify(s.roleId))throw Error("Staff role changed. Refresh.");
                tr.set(sr,staff);tr.set(pr,profile);
                if(!link.exists)tr.set(lr,{uid});
            });
            committed=true;
            if(creating){
                try{await fb().auth.sendPasswordResetEmail(email);}
                catch(e){closeAll();toast("Login created; reset email failed. Use Reset password.",1);refresh();return;}
            }
            if(current(r)){closeAll();toast(creating?"Login created. Password setup email requested.":"User saved to Firebase.");refresh();}
        }catch(e){
            throw new Invalid(authCreated&&!committed?"Authentication login was created, but CRM save did not finish. Check Firebase Authentication and Firestore before retrying. "+e.message:e.message);
        }finally{busy=false;if(button)button.disabled=false;}
    };
    ACT.cloudUserReset=async d=>{
        const r=state, p=r?.byStaff?.get(d.id);
        if(!p||p.roleId==="admin"||!current(r)||!allowed("configure")||busy)return;
        if(!confirm("Send password reset email to "+p.email+"?"))return;
        busy=true;
        try{await fb().auth.sendPasswordResetEmail(p.email);if(current(r))toast("Password reset requested.");}
        catch(e){toast(e.message,1);}finally{busy=false;}
    };
})();
