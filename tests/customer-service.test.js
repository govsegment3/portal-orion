'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const tables={customers:new Map([['CUS-1001',{id:'CUS-1001',name:'Sample',segment:'Regular'}]]),customerDetails:new Map()};
let profile={uid:'uid',legacyId:'u1',roleId:'agent',active:true};
let user={id:'u1',roleId:'agent',active:true}, auth={currentUser:{uid:'uid'},onAuthStateChanged(){}};
const ref=(name,id)=>({name,id});
const db={
    collection(name){return {doc(id){return ref(name,id??'A'.repeat(20));},async get(){return {docs:[...tables[name]].map(([id,d])=>({id,data:()=>d}))};}}},
    async runTransaction(fn){const staged=[];await fn({get:async r=>({exists:tables[r.name].has(r.id),data:()=>tables[r.name].get(r.id)}),set:(r,d)=>staged.push([r,d])});for(const [r,d] of staged)tables[r.name].set(r.id,d);}
};
const DB={customers:[{id:'local'}], tickets:[{id:'local-ticket'}],interactions:[{id:'local-int'}]};
const ctx={window:{OrionFirebase:{auth,db,ready:true},OrionFirebaseSession:{getProfile:()=>profile},addEventListener(){}},me:()=>user,can:()=>true,DB,V:{customers:()=>'',journey:()=>''},ACT:{newTicketM(){},expC(){}},FORMS:{},INP:{gs(){}},S:{},console};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/firebase/firebase-customers.js'),'utf8'),ctx);
(async()=>{
    const api=ctx.window.OrionFirebaseCustomers;
    let rows=await api.list(true);
    assert.equal(rows.length,1); assert.equal(rows[0].name,'Sample');assert.equal(rows[0].email,'');
    const id=await api.save({name:'Test only',segment:'Gold',city:'Jakarta',email:'test@example.invalid',notes:'dummy'});
    assert.equal(id,'CUS-'+'A'.repeat(20));
    const stored=tables.customers.get(id);assert.equal(stored.name,'Test only');assert.ok(!('email' in stored));assert.equal(tables.customerDetails.get(id).email,'test@example.invalid');
    let edited=await api.save({name:'Edited',segment:'Silver',email:'test@example.invalid'},id);assert.equal(edited,id);assert.equal(tables.customers.get(id).since,stored.since);
    await assert.rejects(()=>api.save({name:'X',segment:'bad'}),/Invalid segment/);
    profile={...profile,roleId:'backroom'};user={...user,roleId:'backroom'};
    rows=await api.list(true);assert.equal(rows.find(r=>r.id===id).email,'');await assert.rejects(()=>api.save({name:'X',segment:'Gold'}),/denied/);
    const original=DB.customers;api.withRows(rows,()=>assert.equal(DB.customers,rows),[],[]);assert.equal(DB.customers,original);assert.equal(DB.tickets[0].id,'local-ticket');
    assert.throws(()=>api.withRows([],()=>{throw Error('test');}),/test/);assert.equal(DB.customers,original);
    auth.currentUser=null;await assert.rejects(()=>api.list(),/unavailable/);
    console.log('PASS: customer service mock (read/create/edit, contact isolation, role guard, restore, logout)');
})().catch(e=>{console.error(e);process.exitCode=1;});
