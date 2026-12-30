"use strict";
window.OrionCloudCatalog=(()=>{
    const db=()=>window.OrionFirebase.db, auth=()=>window.OrionFirebase.auth;
    const listing=async k=>(await db().collection(k).get({source:"server"})).docs.map(d=>({...d.data(),id:d.id}));
    const listSetting=async k=>{
        const s=await db().collection("settings").doc(k).get({source:"server"});
        if(!s.exists||!Array.isArray(s.data().values))throw Error("Missing "+k+" settings.");
        return s.data().values;
    };
    const masterKeys=["categories","tags","aux","templates","qaCriteria"];
    const labels={departments:"Department",teams:"Team",channels:"Channel",categories:"Category",tags:"Tag",aux:"Status code",templates:"Reply template",qaCriteria:"QA criterion"};
    async function fetchOperational(){
        const keys=["departments","teams","channels","categories","templates","qaCriteria","tags","aux"];
        const data=await Promise.all(keys.map(k=>["tags","aux"].includes(k)?listSetting(k):listing(k)));
        return Object.fromEntries(keys.map((k,i)=>[k,data[i]]));
    }
    function applyOperational(data){
        if(!data)return;
        for(const k of Object.keys(data)){
            const records=data[k];
            if(k==="channels"){
                DB[k]=records.map(c=>({icon:"plug",health:"Not configured",latency:0,lastSync:null,...(DB[k]||[]).find(x=>x.id===c.id),...c}));
            }else DB[k]=records.map(x=>typeof x==="object"?{...x}:x);
        }
    }
    async function refreshOperational(){
        const uid=auth().currentUser?.uid,key=sid;
        if(!uid||!me())throw Error("Session ended.");
        const data=await fetchOperational();
        if(uid!==auth().currentUser?.uid||key!==sid)throw Error("Session changed.");
        applyOperational(data);
        return data;
    }
    let state=null,busy=false;
    const perm=(m,a)=>me()?.roleId==="admin"&&can(m,a);
    const mod=k=>["departments","teams"].includes(k)?"departments":k==="channels"?"channels":"master";
    const page=k=>mod(k);
    const current=s=>state===s&&s.uid===auth().currentUser?.uid&&s.sid===sid&&perm(s.page,"view");
    const ensure=(s,k,action)=>{
        if(!s||!current(s)||s.status!=="ready"||mod(k)!==s.page||!perm(s.page,action))throw Error("Access or session changed.");
    };
    async function load(s){
        try{
            let data;
            if(s.page==="departments"){
                const [departments,teams,staff]=await Promise.all(["departments","teams","staff"].map(listing));
                data={departments,teams,staff};
            }else if(s.page==="channels")data={channels:await listing("channels")};
            else{
                const vals=await Promise.all(masterKeys.map(k=>["tags","aux"].includes(k)?listSetting(k):listing(k)));
                data=Object.fromEntries(masterKeys.map((k,i)=>[k,vals[i]]));
            }
            if(!current(s))return;
            s.data=data;s.status="ready";
        }catch(e){if(current(s)){s.status="error";s.error=e.message;}}
        if(current(s)&&parse().p===s.page)render();
    }
    function refresh(){state=null;render();}
    ACT.catalogRefresh=()=>refresh();
    const actionBtn=(label,act,d)=>btn(label,act,d,"x");
    const rowActions=(k,x)=>{
        const id=x.id, module=mod(k);
        const a=k==="channels"?"configure":"edit";
        return (perm(module,a)&&!(k==="aux"&&["Available","Offline"].includes(x.name))&&(!["tags","aux"].includes(k)||perm(module,"configure"))?actionBtn("Edit","catalogEdit",{kind:k,id}):"")+
            (module==="master"&&perm(module,"delete")&&(!["tags","aux"].includes(k)||perm(module,"configure"))&&!(k==="aux"&&["Available","Offline"].includes(x.name))?actionBtn("Delete","catalogDelete",{kind:k,id}):"");
    };
    function grid(k,rows,cols){
        return table("catalog_"+k,[...cols,{k:"actions",l:"Actions",h:x=>rowActions(k,x)}],rows,{sort:"name",dir:1,size:20});
    }
    function add(k){
        return perm(mod(k),"create")&&(!["tags","aux"].includes(k)||perm("master","configure"))
            ?btn("Add "+labels[k].toLowerCase(),"catalogEdit",{kind:k},"p","plus"):"";
    }
    function display(p){
        if(!perm(p,"view"))return ph("Administration","Access denied.");
        if(!state||state.page!==p||state.uid!==auth().currentUser?.uid||state.sid!==sid){
            state={page:p,uid:auth().currentUser?.uid,sid,status:"loading"};void load(state);
        }
        const s=state;
        const titles={departments:"Departments and teams",channels:"Channel integration",master:"Master data"};
        const heading=ph(titles[p],"Configuration from Cloud Firestore.",btn("Refresh","catalogRefresh",{},"x"));
        if(s.status==="loading")return heading+'<div class="inf">Loading configuration...</div>';
        if(s.status==="error")return heading+'<div class="err">'+esc(s.error)+'</div>';
        const name={k:"name",l:"Name",h:x=>'<b>'+esc(x.name)+'</b>'};
        if(p==="departments"){
            const members=(k,id)=>s.data.staff.filter(u=>(u[k]||[]).includes(id)).map(u=>u.name).join(", ")||"None";
            return heading+'<div class="grid">'+card("Departments",grid("departments",s.data.departments,[name,
                {k:"members",l:"Members",h:x=>esc(members("depts",x.id))}]),"s12",add("departments"))+
                card("Teams",grid("teams",s.data.teams,[name,{k:"leadId",l:"Team leader",h:x=>esc(s.data.staff.find(u=>u.id===x.leadId)?.name||"-")},
                    {k:"members",l:"Members",h:x=>esc(members("teams",x.id))}]),"s12",add("teams"))+"</div>";
        }
        if(p==="channels"){
            const rows=s.data.channels;
            return heading+kpis([["Total channels",rows.length],["Enabled",rows.filter(x=>x.enabled).length],["Disabled",rows.filter(x=>!x.enabled).length]])+
                '<div class="wrn">Channel configuration controls the simulated inbox. External connections are not configured. Do not enter tokens or secrets.</div>'+
                card("Channel configuration",grid("channels",rows,[name,{k:"kind",l:"Type"},{k:"account",l:"Account reference"},
                    {k:"enabled",l:"Status",h:x=>bdg(x.enabled?"Enabled":"Disabled",x.enabled?"good":"")},
                    {k:"slaSec",l:"Answer target",h:x=>F.dur(x.slaSec)}]),"s12",add("channels"));
        }
        const tabBar=tabs("cloudMaster",[["categories","Categories"],["tags","Tags"],["aux","Status codes"],["templates","Reply templates"],["qaCriteria","QA criteria"]]);
        const k=S.tab.cloudMaster,rows=["tags","aux"].includes(k)?s.data[k].map((v,i)=>({id:String(i),name:v})):s.data[k];
        const fields={categories:{k:"subs",l:"Subcategories",h:x=>esc((x.subs||[]).join(", "))},
            templates:{k:"text",l:"Reply text",h:x=>esc(x.text)},qaCriteria:{k:"weight",l:"Weight (%)"}};
        const sum=k==="qaCriteria"?rows.reduce((n,x)=>n+Number(x.weight),0):100;
        return heading+tabBar+(sum!==100?'<div class="err">QA weights total '+esc(sum)+'%. Adjust to 100% before use.</div>':"")+
            card(labels[k],grid(k,rows,[name,...(fields[k]?[fields[k]]:[])]),"s12",add(k));
    }
    const record=(s,k,id)=>["tags","aux"].includes(k)?(id!==""&&s.data[k][Number(id)]!==undefined?{id,name:s.data[k][Number(id)]}:null):s.data[k].find(x=>x.id===id);
    const actionFor=(k,id)=>id?(k==="channels"?"configure":"edit"):"create";
    ACT.catalogEdit=d=>{
        const s=state,k=d.kind,id=d.id||"";
        try{
            ensure(s,k,actionFor(k,id));
            if(["tags","aux"].includes(k)&&!perm("master","configure"))throw Error("Configure permission required.");
            const x=id?record(s,k,id):null;
            if(id&&!x)throw Error("Record not found.");
            if(k==="aux"&&["Available","Offline"].includes(x?.name))throw Error("Required status codes are protected.");
            const fields=[{n:"name",l:"Name",v:x?.name||"",req:1,w:1,at:'maxlength="120"'}];
            if(k==="teams")fields.push({n:"leadId",l:"Team leader",t:"select",ph:"No lead",v:x?.leadId||"",o:s.data.staff.filter(u=>u.active&&u.roleId==="supervisor").map(u=>[u.id,u.name])});
            if(k==="channels")fields.push({n:"account",l:"Account reference (no secrets)",v:x?.account||"",w:1,at:'maxlength="120"'},
                {n:"slaSec",l:"Answer target (seconds)",t:"number",v:x?.slaSec||60,req:1,at:'min="1" max="31536000" step="1"'},
                {n:"enabled",l:"Status",t:"select",v:x?.enabled===false?"false":"true",o:[["true","Enabled"],["false","Disabled"]]});
            if(k==="categories")fields.push({n:"subs",l:"Subcategories (comma-separated)",v:(x?.subs||[]).join(", "),w:1});
            if(k==="templates")fields.push({n:"text",l:"Reply text",v:x?.text||"",t:"area",req:1,w:1});
            if(k==="qaCriteria")fields.push({n:"weight",l:"Weight (%)",v:x?.weight||10,t:"number",req:1,at:'min="1" max="100" step="1"'});
            formModal((id?"Edit ":"Add ")+labels[k].toLowerCase(),"catalogSave",fields,{d:{kind:k,id},save:"Save changes"});
        }catch(e){toast(e.message,1);}
    };
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    function integer(v,min,max){const n=Number(v);if(!Number.isSafeInteger(n)||n<min||n>max)throw Error("Invalid number.");return n;}
    async function save(p,d){
        const s=state,k=d.kind,id=d.id||"";
        ensure(s,k,actionFor(k,id));
        const x=id?record(s,k,id):null;
        if(id&&!x)throw Error("Record unavailable.");
        const limit=["departments","teams"].includes(k)?100:120;
        const name=String(p.name||"").trim();
        if(!name||name.length>limit)throw Error("Enter a valid name (max "+limit+" characters).");
        if(["tags","aux"].includes(k)){
            if(!perm("master","configure"))throw Error("Configure permission required.");
            await db().runTransaction(async tr=>{
                const ref=db().collection("settings").doc(k),snap=await tr.get(ref),a=snap.data()?.values;
                if(!same(a,s.data[k]))throw Error("List changed. Refresh and retry.");
                if(id&&k==="aux"&&["Available","Offline"].includes(a[Number(id)]))throw Error("Required status protected.");
                if(a.some((v,i)=>v.toLowerCase()===name.toLowerCase()&&(!id||i!==Number(id))))throw Error("Name already exists.");
                const next=[...a];if(id)next[Number(id)]=name;else next.push(name);
                if(next.length>100)throw Error("Maximum 100 entries.");
                tr.update(ref,{values:next});
            });
            return;
        }
        const latest=await listing(k);
        if(latest.some(v=>v.id!==id&&String(v.name).toLowerCase()===name.toLowerCase()))throw Error("Name already exists.");
        let patch={name};
        if(k==="teams")patch.leadId=p.leadId||"";
        if(k==="channels"){
            if(!["true","false"].includes(p.enabled))throw Error("Invalid status.");
            patch={...patch,account:String(p.account||"").trim(),slaSec:integer(p.slaSec,1,31536000),enabled:p.enabled==="true"};
            if(patch.account.length>120)throw Error("Account reference too long.");
            if(!id)Object.assign(patch,{kind:"custom",icon:"plug"});
        }
        if(k==="categories"){
            patch.subs=[...new Set(String(p.subs||"").split(",").map(v=>v.trim()).filter(Boolean))];
            if(patch.subs.length>40||patch.subs.some(v=>v.length>100))throw Error("Check subcategories.");
        }
        if(k==="templates"){patch.text=String(p.text||"").trim();if(!patch.text||patch.text.length>5000)throw Error("Enter reply text (max 5000 characters).");}
        if(k==="qaCriteria")patch.weight=integer(p.weight,1,100);
        ensure(s,k,actionFor(k,id));
        const ref=id?db().collection(k).doc(id):db().collection(k).doc();
        if(id){
            await db().runTransaction(async tr=>{
                const snap=await tr.get(ref);
                if(!snap.exists||Object.keys(patch).some(field=>!same(snap.data()[field],x[field])))throw Error("Record changed. Refresh and retry.");
                tr.update(ref,patch);
            });
        }else await ref.set({id:ref.id,...patch});
    }
    FORMS.catalogSave=async(p,d,f)=>{
        if(busy)return;busy=true;const b=f.querySelector("button.btn.p");if(b)b.disabled=true;
        try{await save(p,d);pop();toast("Saved to Cloud Firestore.");refresh();}
        catch(e){throw new Invalid(e.message);}finally{busy=false;if(b)b.disabled=false;}
    };
    ACT.catalogDelete=d=>{
        const s=state,k=d.kind,id=d.id;
        try{
            ensure(s,k,"delete");
            if(mod(k)!=="master")throw Error("Referenced operational records cannot be deleted.");
            const x=record(s,k,id);if(!x)throw Error("Record unavailable.");
            if(k==="aux"&&["Available","Offline"].includes(x.name))throw Error("Required status protected.");
            confirmM("Delete "+x.name,"Existing history remains unchanged. This entry will no longer be available in the master list.","Delete","catalogDelete",{kind:k,id});
        }catch(e){toast(e.message,1);}
    };
    FORMS.catalogDelete=async(p,d,f)=>{
        if(busy)return;busy=true;const b=f.querySelector("button.btn.d");if(b)b.disabled=true;
        try{
            const s=state,k=d.kind,id=d.id;
            ensure(s,k,"delete");
            if(mod(k)!=="master")throw Error("Deletion unavailable.");
            if(s.data[k].length<=1)throw Error("Keep at least one item.");
            if(["tags","aux"].includes(k)){
                if(!perm("master","configure"))throw Error("Configure permission required.");
                await db().runTransaction(async tr=>{
                    const ref=db().collection("settings").doc(k),snap=await tr.get(ref),a=snap.data()?.values;
                    if(!same(a,s.data[k]))throw Error("List changed. Refresh.");
                    if(k==="aux"&&["Available","Offline"].includes(a[Number(id)]))throw Error("Required status protected.");
                    tr.update(ref,{values:a.filter((_,i)=>i!==Number(id))});
                });
            }else{
                const x=record(s,k,id),ref=db().collection(k).doc(id);
                await db().runTransaction(async tr=>{
                    const snap=await tr.get(ref);
                    if(!snap.exists||snap.data().name!==x?.name)throw Error("Record changed. Refresh.");
                    tr.delete(ref);
                });
            }
            pop();toast("Deleted from Firestore.");refresh();
        }catch(e){throw new Invalid(e.message);}finally{busy=false;if(b)b.disabled=false;}
    };
    return {display,fetchOperational,applyOperational,refreshOperational};
})();
V.departments=()=>window.OrionCloudCatalog.display("departments");
