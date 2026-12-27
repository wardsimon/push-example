import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const code=readFileSync(new URL("../public/sw.js",import.meta.url),"utf8");
function fixture(reject=false){
 const handlers:Record<string,Function>={},states:string[]=[],shows:unknown[]=[];
 runInNewContext(code,{URL,Date,self:{location:{origin:"https://push.example.test"},addEventListener:(k:string,v:Function)=>handlers[k]=v,registration:{showNotification:async(...args:unknown[])=>{shows.push(args);if(reject)throw Error("blocked")}},clients:{matchAll:async()=>[{url:"https://push.example.test/",postMessage:(x:{state:string})=>states.push(x.state)}]}}});
 return {states,shows,async push(data:unknown){let p:Promise<unknown>|undefined;handlers.push({data:{json:()=>data},waitUntil:(x:Promise<unknown>)=>p=x});assert.ok(p);await p}};
}
test("valid push reports actual receipt then successful display request",async()=>{const t=fixture();await t.push({v:1,type:"test-notification"});assert.deepEqual(t.states,["received","display-requested"]);assert.equal(t.shows.length,1)});
test("invalid push never sends notification and reports diagnostic",async()=>{const t=fixture();await t.push({v:2});assert.deepEqual(t.states,["received","invalid-payload"]);assert.equal(t.shows.length,0)});
test("display failure remains distinguishable from provider delivery",async()=>{const t=fixture(true);await t.push({v:1,type:"test-notification"});assert.deepEqual(t.states,["received","display-failed"]);assert.equal(t.shows.length,1)});
