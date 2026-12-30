'use strict';

/* Customer summary and contact details are deliberately separate.
   Cloud records exist only in memory; original renderers borrow arrays synchronously. */
window.OrionFirebaseCustomers = (() => {
    const segments = ['Regular','Silver','Gold','Corporate'];
    const idPattern = /^CUS-(?:1001|[A-Za-z0-9]{20})$/;
    function context() {
        const {auth,db,ready} = window.OrionFirebase;
        const user = auth.currentUser, p = window.OrionFirebaseSession.getProfile(), u = me();
        if (!ready || !user || !p || !u || !p.active || p.uid !== user.uid ||
            p.legacyId !== u.id || p.roleId !== u.roleId ||
            !['agent','backroom','supervisor'].includes(p.roleId))
            throw new Error('Customer access unavailable.');
        return {db, uid:user.uid, role:p.roleId, key:JSON.stringify([user.uid,p.roleId,p.legacyId,p.depts||[]])};
    }
    function check(ctx) {
        if (context().key !== ctx.key) throw new Error('Your session has changed.');
    }
    const text = (v,max,required=false) => {
        const s=String(v??'').trim();
        if ((required&&!s)||s.length>max) throw new Error('Invalid customer field (maximum '+max+' characters).');
        return s;
    };
    async function list(includeDetails=false) {
        const ctx=context();
        const withDetails=includeDetails && ['agent','supervisor'].includes(ctx.role);
        const [summary,details]=await Promise.all([
            ctx.db.collection('customers').get({source:'server'}),
            withDetails ? ctx.db.collection('customerDetails').get({source:'server'}) : Promise.resolve(null)
        ]);
        check(ctx);
        const privateRows=new Map((details?.docs||[]).map(d=>[d.id,d.data()]));
        return summary.docs.map(doc=>{
            const d=doc.data(), p=privateRows.get(doc.id)||{};
            if(!idPattern.test(doc.id)||d.id!==doc.id||typeof d.name!=='string')
                throw new Error('Invalid customer document: '+doc.id);
            return {id:doc.id,name:d.name,segment:d.segment,city:d.city||'',since:d.since||null,
                phone:p.phone||'',email:p.email||'',address:p.address||'',notes:p.notes||''};
        });
    }
    async function save(payload,id) {
        const ctx=context();
        if(ctx.role!=='agent'||!can('customers',id?'edit':'create')) throw new Error('Customer write access denied.');
        if(id&&!idPattern.test(id)) throw new Error('Invalid customer ID.');
        if(!segments.includes(payload.segment)) throw new Error('Invalid segment.');
        const customerId=id||'CUS-'+ctx.db.collection('customers').doc().id;
        const ref=ctx.db.collection('customers').doc(customerId);
        const details=ctx.db.collection('customerDetails').doc(customerId);
        const common={id:customerId,name:text(payload.name,160,true),segment:payload.segment,city:text(payload.city,100)};
        const contact={phone:text(payload.phone,40),email:text(payload.email,254),
            address:text(payload.address,500),notes:text(payload.notes,2000)};
        if (contact.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) throw new Error('Invalid email address.');
        await ctx.db.runTransaction(async tr=>{
            const snap=await tr.get(ref);
            check(ctx);
            if(id&&!snap.exists) throw new Error('Customer not found.');
            if(!id&&snap.exists) throw new Error('Customer ID conflict.');
            const since=snap.exists&&Number.isSafeInteger(snap.data().since)?snap.data().since:Date.now();
            tr.set(ref,{...common,since});
            tr.set(details,contact);
        });
        check(ctx);
        return customerId;
    }
    // No storage writes or asynchronous calls are permitted inside this render adapter.
    function withRows(customers, fn, tickets, interactions) {
        const db=DB, oldCustomers=db.customers, oldTickets=db.tickets, oldInteractions=db.interactions;
        db.customers=customers;
        if(tickets!==undefined)db.tickets=tickets;
        if(interactions!==undefined)db.interactions=interactions;
        try{return fn();}finally{db.customers=oldCustomers;db.tickets=oldTickets;db.interactions=oldInteractions;}
    }
    return {context,list,save,withRows};
})();

window.OrionFirebaseCustomerView = (() => {
    const service=window.OrionFirebaseCustomers;
    const legacyCustomers=V.customers, legacyJourney=V.journey, legacyNewTicket=ACT.newTicketM;
    const legacyExport=ACT.expC;
    let state=null;
    const pages=['customers','journey'];
    function key(){try{return service.context().key;}catch(e){return null;}}
    function clear(){state=null;S._cus=[];}
    function getState(){
        const k=key();
        if(!k){clear();return null;}
        if(state?.key!==k)state={key:k,status:'idle',rows:[],tickets:[],error:''};
        return state;
    }
    async function load(s){
        if(!s||s.status==='loading')return;
        s.status='loading';s.rows=[];s.tickets=[];s.error='';S._cus=[];
        try{
            const [rows, tickets, interactions] = await Promise.all([

    service.list(true),

    window.OrionFirebaseTickets.getTickets(),

    window.OrionFirebaseInbox.listForJourney()

]);
            if(state!==s||key()!==s.key)return;
            s.rows = rows;

s.tickets = tickets;

s.interactions = interactions;

s.status = 'ready';
        }catch(e){
            if(state!==s||key()!==s.key)return;
            s.error=e.message||'Unable to load customers.';s.status='error';
        }
        if(state===s&&key()===s.key&&pages.includes(parse().p))render();
    }
    function refresh(){
        const s=getState();if(!s||s.status==='loading')return;
        load(s);if(pages.includes(parse().p))render();
    }
    ACT.refreshFirebaseCustomers=refresh;
    function toolbar(s,journey){
        const message=s.status==='loading'?'Loading from Firebase…':s.status==='error'?s.error:
            'Data source: Cloud Firestore — customers, tickets and pilot interactions';
        return '<div class="row" style="margin-bottom:12px"><span class="mut sm">'+esc(message)+'</span><span class="sp"></span>'+
            btn('Refresh','refreshFirebaseCustomers')+'</div>';
    }
    function show(original,id,u,journey=false){
        const s=getState();
        if(!s||!can('customers','view')||(journey&&!can('journey')))return ph('Customers','Customer access unavailable.');
        if(s.status==='idle')load(s);
        const bar=toolbar(s,journey);
        if(s.status!=='ready')return bar+empty(s.status==='error'?'Unable to load data':'Loading customers');
        if(id&&!s.rows.some(c=>c.id===id))return bar+empty('Customer not found');
        if(journey&&!s.rows.length)return bar+empty('No customers yet');
        return bar + service.withRows(

    s.rows,

    () => original(id, u),

    s.tickets,

    s.interactions || []

);
    }
    V.customers=(id,u)=>show(legacyCustomers,id,u);
    V.journey=(id,u)=>show(legacyJourney,id,u,true);
    ACT.custM=d=>{
        const s=getState();
        if(!s||s.status!=='ready'||me()?.roleId!=='agent'||!can('customers',d.id?'edit':'create')){
            toast('Customer write access unavailable.',1);return;
        }
        const c=d.id?s.rows.find(x=>x.id===d.id):{segment:'Regular'};
        if(!c){toast('Customer not found.',1);return;}
        formModal(d.id?'Edit '+c.name:'New customer','cust',custFields(c),{d,save:d.id?'Save changes':'Create customer'});
    };
    FORMS.cust=async(p,d,f)=>{
        const button=f.querySelector('button:not([type="button"])');
        if(button?.disabled)return;
        if(button)button.disabled=true;
        try{
            const id=await service.save(p,d.id);
            pop();clear();
            if(parse().p==='customers'&&parse().id===id)render();else go('#/customers/'+id);
            toast('Customer saved to Firebase.');
        }catch(e){throw new Invalid(e.message);}
        finally{if(button)button.disabled=false;}
    };
    ACT.expC=d=>{
        if(!state||state.key!==key()||state.status!=='ready'||!can('customers','export')){
            toast('Customer export unavailable.',1);return;
        }
        return legacyExport(d);
    };
    // The existing form renderer is reused; the customer dropdown is filled by server data.
    let opening=false;
    ACT.newTicketM=async d=>{
        if(me()?.roleId!=='agent'||!can('tickets','create')){
            toast('Only Agent can create a Firebase manual ticket at this stage.',1);return;
        }
        if (d.parent) {

    toast(
        'Child ticket creation is not migrated yet.',
        1
    );

    return;

}
        if(opening)return;
        opening=true;
        const k=key(), route=location.hash;
        try{
            await window.OrionCloudCatalog.refreshOperational();
            const [customers, slaSnapshot] = await Promise.all([
    service.list(),

    window.OrionFirebase.db
        .collection("settings")
        .doc("ticketSla")
        .get({ source: "server" })
]);

if (!slaSnapshot.exists) {
    throw new Error("Ticket SLA settings not found.");
}

const cloudSlaHours = slaSnapshot.data().slaHours;
            if(key()!==k||location.hash!==route)return;
            if(!customers.length){toast('Create a customer first.',1);return;}
            let interactions = [];

if (d.int) {

    interactions =
        await window.OrionFirebaseInbox.list();

    if (
        key() !== k ||
        location.hash !== route
    ) return;

    const interaction = interactions.find(
        x => x.id === d.int
    );

    if (
        !interaction ||
        interaction.ticketId ||
        !['active', 'pending'].includes(
            interaction.status
        )
    ) {

        toast('Interaction unavailable.', 1);

        return;

    }
}

service.withRows(

    customers,

    () => legacyNewTicket({
        ...d,
        cloudSlaHours
    }),

    undefined,

    interactions

);

        }catch(e){toast(e.message,1);}
        finally{opening=false;}
    };
    window.OrionFirebase.auth.onAuthStateChanged(()=>{if(state&&state.key!==key())clear();});
    window.addEventListener('hashchange',()=>{if(!pages.includes(parse().p)&&state)clear();});
    return {refresh};
})();

// Global search must not return local-only customers or tickets.
(() => {
    let timer, generation=0;
    const legacySearch=INP.gs;
    INP.gs=(d,el)=>{
        clearTimeout(timer);
        const gen=++generation, q=el.value.trim(), box=$('#gsr');
        if(!box)return;
        if(q.length<2){box.innerHTML='';return;}
        const u=me();
        if(u?.roleId==='admin')return legacySearch(d,el);
        let ctx;
        try{ctx=window.OrionFirebaseCustomers.context();}
        catch(e){box.innerHTML='<div class="pop">'+empty('Search unavailable')+'</div>';return;}
        box.innerHTML='<div class="pop">'+empty('Searching Firebase…')+'</div>';
        const stillCurrent=()=>gen===generation&&$('#gs')===el&&el.value.trim()===q&&$('#gsr')===box;
        timer=setTimeout(async()=>{
            try{
                const [customers,tickets]=await Promise.all([
                    window.OrionFirebaseCustomers.list(can('customers')&&can('customers','view')),
                    can('tickets','view')?window.OrionFirebaseTickets.getTickets():Promise.resolve([])
                ]);
                window.OrionFirebaseCustomers.context();
                if(!stillCurrent()||window.OrionFirebaseCustomers.context().key!==ctx.key)return;
                const results=[], names=new Map(customers.map(c=>[c.id,c.name]));
                if(can('customers')&&can('customers','view'))customers.filter(c=>has(q,c.name,c.id,c.phone)).slice(0,5)
                    .forEach(c=>results.push(['user',c.name,c.id,'#/customers/'+c.id]));
                if(can('tickets'))tickets.filter(t=>has(q,t.id,t.subject,names.get(t.customerId))).slice(0,5)
                    .forEach(t=>results.push(['ticket',t.subject,t.id+', '+t.status,'#/tickets/'+t.id]));
                box.innerHTML='<div class="pop">'+(results.map(x=>
                    '<button class="it" data-act="gsGo" data-h="'+esc(x[3])+'">'+ic(x[0])+
                    '<span><b class="b">'+esc(x[1])+'</b><span class="mut sm" style="display:block">'+esc(x[2])+'</span></span></button>'
                ).join('')||empty('No matches in Firebase'))+'</div>';
            }catch(e){if(stillCurrent())box.innerHTML='<div class="pop">'+empty('Search unavailable')+'</div>';}
        },350);
    };
})();
