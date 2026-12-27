import test from "node:test";
import assert from "node:assert/strict";
import {base64url} from "../src/transport.ts";
import {configure} from "../src/configuration.ts";
import {createStatelessApi,IsolateRateLimit} from "../src/stateless.ts";
import {assetCsp,createWorker,trustedSiteOwner} from "../worker/index.ts";
async function fixture(){
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const key=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
 const env={PUSH_ENABLED:"true",PUSH_OWNER_EMAIL:"owner@example.test",PUSH_VAPID_PRIVATE_JWK:JSON.stringify(await crypto.subtle.exportKey("jwk",pair.privateKey)),PUSH_VAPID_PUBLIC_KEY:base64url(new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey))),PUSH_VAPID_CONTACT:"https://example.test/contact",PUSH_VAULT_KEY:base64url(crypto.getRandomValues(new Uint8Array(32)))};
 const subscription={endpoint:"https://fcm.googleapis.com/wp/synthetic-subscription-token",expirationTime:null,keys:{p256dh:base64url(new Uint8Array(await crypto.subtle.exportKey("raw",key.publicKey))),auth:base64url(crypto.getRandomValues(new Uint8Array(16)))}};
 return {env,subscription,config:(await configure(env))!};
}
const origin="https://push.example.test";
function request(path:string,body?:unknown,owner:string|null="user-a",email="owner@example.test",base=origin,source=base){
 return new Request(base+path,{method:body===undefined?"GET":"POST",headers:{...(owner?{"oai-authenticated-user-id":owner,"oai-authenticated-user-email":email}:{}),...(body===undefined?{}:{"Content-Type":"application/json","X-Push-Action":"test-pwa","Origin":source})},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
test("public status and denial never reveal configured owner or keys",async()=>{const {env,subscription}=await fixture();let calls=0;const w=createWorker(async()=>{calls++;return new Response(null,{status:201})},new IsolateRateLimit());
 for(const r of [request("/api/status",undefined,null),request("/api/status",undefined,"user-b","another@example.test")]){const x=await w.fetch(r,env);assert.deepEqual(await x.json(),{authorized:false,configured:false,publicKey:null,nextTestAt:0});assert.equal(x.headers.get("Cache-Control"),"no-store")}
 assert.equal((await w.fetch(request("/api/enroll",{subscription},null),env)).status,403);
 assert.equal(trustedSiteOwner(request("/api/status",undefined,"user-a","another@example.test"),env),null);assert.equal(calls,0);
});
test("owner enrollment seals endpoint and send accepts only the fixed encrypted transport request",async()=>{const {env,subscription}=await fixture();const calls:Request[]=[];const w=createWorker(async r=>{calls.push(r);return new Response(null,{status:201})},new IsolateRateLimit());
 const enrolled=await w.fetch(request("/api/enroll",{subscription}),env);assert.equal(enrolled.status,200);const proof=await enrolled.json();assert.equal(JSON.stringify(proof).includes(subscription.endpoint),false);assert.ok(proof.expires<=Date.now()+15*60_000);
 const body={proof:proof.proof,deviceId:proof.deviceId};assert.equal((await w.fetch(request("/api/test",body,"user-b"),env)).status,409);
 assert.equal((await w.fetch(request("/api/test",body,"user-a","owner@example.test","https://other.example.test"),env)).status,409);
 assert.equal((await w.fetch(request("/api/test",{...body,deviceId:"A".repeat(43)}),env)).status,409);
 assert.equal((await w.fetch(request("/api/test",{...body,message:"arbitrary"}),env)).status,400);
 assert.equal((await w.fetch(request("/api/test",body,"user-a","owner@example.test",origin,"https://other.example.test"),env)).status,403);
 assert.equal(calls.length,0);
 const result=await w.fetch(request("/api/test",body),env);assert.equal(result.status,200);assert.equal((await result.json()).result,"accepted");assert.equal(calls.length,1);assert.equal(calls[0].url,subscription.endpoint);assert.equal(calls[0].redirect,"manual");assert.equal(calls[0].headers.get("Content-Encoding"),"aes128gcm");assert.equal(calls[0].headers.get("Urgency"),"normal");
 assert.equal((await w.fetch(request("/api/test",body),env)).status,429);assert.equal(calls.length,1);
});
test("proof expiry and tampering, invalid endpoints, and disabled config fail closed",async()=>{const {config,subscription}=await fixture();let now=Date.now(),calls=0;const api=createStatelessApi({config,owner:"user-a",limiter:new IsolateRateLimit(),now:()=>now,fetcher:async()=>{calls++;return new Response(null,{status:201})}});
 const r=await api(request("/api/enroll",{subscription}));const proof=await r.json();
 const bad={...proof.proof,ciphertext:(proof.proof.ciphertext[0]==="A"?"B":"A")+proof.proof.ciphertext.slice(1)};
 assert.equal((await api(request("/api/test",{proof:bad,deviceId:proof.deviceId}))).status,409);
 assert.equal((await api(request("/api/enroll",{subscription:{...subscription,endpoint:"https://host.invalid/wp/synthetic-subscription-token"}}))).status,400);
 now+=15*60_000;
 assert.equal((await api(request("/api/test",{proof:proof.proof,deviceId:proof.deviceId}))).status,409);
 assert.equal(calls,0);
 const disabled=createStatelessApi({config:null,owner:"user-a",limiter:new IsolateRateLimit(),fetcher:async()=>{calls++;return new Response(null,{status:201})}});
 assert.equal((await disabled(request("/api/enroll",{subscription}))).status,503);assert.equal(calls,0);
});
test("isolate rate claim is synchronous, bounded and prevents same-isolate concurrency",()=>{const limiter=new IsolateRateLimit();const now=Date.now();for(let i=0;i<5;i++){assert.equal(limiter.claim(now+i*60_000),true);assert.equal(limiter.claim(now+i*60_000),false);}assert.equal(limiter.claim(now+5*60_000),false);assert.equal(limiter.claim(now+86_400_000),true)});
test("concurrent attempts can claim only once per isolate",async()=>{const {config,subscription}=await fixture();let calls=0;const api=createStatelessApi({config,owner:"user-a",limiter:new IsolateRateLimit(),fetcher:async()=>{calls++;return new Response(null,{status:201})}});
 const {proof,deviceId}=await (await api(request("/api/enroll",{subscription}))).json();
 const results=await Promise.all(Array.from({length:6},()=>api(request("/api/test",{proof,deviceId}))));assert.equal(results.filter(x=>x.status===200).length,1);assert.equal(results.filter(x=>x.status===429).length,5);assert.equal(calls,1);
});

test("HTML security policy uses a fresh strong nonce, never unsafe-inline",()=>{
 const a=assetCsp(true),b=assetCsp(true),n=a.match(/'nonce-([A-Za-z0-9+/]{32})'/);
 assert.ok(n);assert.notEqual(a,b);assert.equal(atob(n[1]).length,24);
 assert.ok(a.includes("script-src 'self'"));assert.ok(a.includes("object-src 'none'"));
 assert.ok(a.includes("connect-src 'self'"));assert.ok(!a.includes("unsafe-inline"));assert.ok(!a.includes("unsafe-eval"));
 assert.ok(!assetCsp(false).includes("nonce-"));
});
