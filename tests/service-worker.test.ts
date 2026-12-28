import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const code=readFileSync(new URL("../public/sw.js",import.meta.url),"utf8");
const root="https://push.example.test/";
function fixture(reject=false){
 const handlers:Record<string,Function>={},states:string[]=[],shows:any[]=[],opened:string[]=[],focused:string[]=[];
 const page={id:"page",type:"window",url:root,focus:async()=>focused.push(root),postMessage:(x:{state:string})=>states.push(x.state)};
 const foreign={id:"foreign",type:"window",url:"https://other.invalid/",postMessage:()=>{throw Error("foreign receipt")}};
 runInNewContext(code,{URL,Date,crypto,self:{location:{origin:new URL(root).origin},addEventListener:(k:string,v:Function)=>handlers[k]=v,registration:{showNotification:async(...args:unknown[])=>{shows.push(args);if(reject)throw Error("blocked")}},clients:{matchAll:async()=>[page,foreign],openWindow:async(url:string)=>opened.push(url)}}});
 const fire=async(name:string,event:Record<string,unknown>)=>{let p:Promise<unknown>|undefined;handlers[name]({...event,waitUntil:(x:Promise<unknown>)=>p=x});if(p)await p;};
 return {states,shows,opened,focused,page,fire,push:(data:unknown)=>fire("push",{data:{json:()=>data}})};
}
test("valid pushes request separate generic notifications and actual receipts",async()=>{
 const t=fixture();await t.push({v:1,type:"test-notification"});await t.push({v:1,type:"test-notification"});
 assert.deepEqual(t.states,["received","display-requested","received","display-requested"]);assert.equal(t.shows.length,2);
 const a=t.shows[0][1],b=t.shows[1][1];assert.match(a.tag,/^push-demo-test-[a-f0-9-]{36}$/);assert.notEqual(a.tag,b.tag);
 assert.equal(a.body,"Your test notification arrived.");assert.equal(a.data,undefined);
 let closed=0;await t.fire("notificationclick",{notification:{tag:a.tag,close:()=>closed++}});
 await t.fire("notificationclick",{notification:{tag:"push-demo-test",close:()=>closed++}});
 await t.fire("notificationclick",{notification:{tag:"push-local-test",close:()=>closed++}});
 await t.fire("notificationclick",{notification:{tag:"push-demo-test-bogus",close:()=>closed++}});
 assert.equal(closed,3);assert.deepEqual(t.focused,[root,root]);assert.deepEqual(t.opened,[]);
});
test("invalid or extra payload fields never display private content",async()=>{
 const t=fixture();await t.push({v:2});await t.push({v:1,type:"test-notification",title:"private"});
 assert.deepEqual(t.states,["received","invalid-payload","received","invalid-payload"]);assert.equal(t.shows.length,0);
});
test("display failure remains distinguishable from provider delivery",async()=>{const t=fixture(true);await t.push({v:1,type:"test-notification"});assert.deepEqual(t.states,["received","display-failed"]);assert.equal(t.shows.length,1)});
test("receipt read is controlled same-origin only, volatile and contains no identifiers",async()=>{
 const t=fixture(),reply:any[]=[];
 const read=(source=t.page,data={type:"push-studio-receipt-request"})=>t.fire("message",{source,data,ports:[{postMessage:(x:any)=>reply.push(JSON.parse(JSON.stringify(x)))}]});
 await read();assert.deepEqual(reply.pop(),{type:"push-studio-receipt-request",receipt:null});
 await read({...t.page,id:"unknown"});await read({...t.page,url:"https://evil.invalid/"});await read(t.page,{type:"push-studio-receipt-request",extra:"private"} as any);assert.equal(reply.length,0);
 await t.push({v:1,type:"test-notification"});await read();
 const received=reply.pop();assert.equal(received.receipt.state,"display-requested");assert.deepEqual(Object.keys(received.receipt).sort(),["at","state","type"]);
 const fresh=fixture(),other:any[]=[];await fresh.fire("message",{source:fresh.page,data:{type:"push-studio-receipt-request"},ports:[{postMessage:(x:any)=>other.push(x)}]});assert.equal(other[0].receipt,null);
});
