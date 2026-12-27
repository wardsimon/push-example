import {base64url,decodeUrl,normalizeSubscription,sendGenericPush,type PushSubscriptionInput,type PushVapid} from "./transport.ts";
import type {Configuration} from "./configuration.ts";

const proofEncoder=new TextEncoder(),proofDecoder=new TextDecoder("utf-8",{fatal:true});
const PROOF_TTL=15*60_000,PROOF_GAP=60_000,PROOF_DAY=86_400_000,PROOF_LIMIT=5;
class ApiError extends Error { constructor(readonly status:number,message:string){super(message)} }
function proofAad(owner:string,origin:string,key:string){return proofEncoder.encode(JSON.stringify(["push-studio-proof-v1",owner,origin,key]))}
function decodeProofCipher(value:unknown){
 if(typeof value!=="string"||value.length>6144||!/^[-_A-Za-z0-9]+$/.test(value))throw Error("invalid proof");
 const bytes=Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(value.length/4)*4,"=")),ch=>ch.charCodeAt(0));
 if(base64url(bytes)!==value)throw Error("invalid proof");return bytes;
}
export async function fingerprint(sub:PushSubscriptionInput){
 return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",proofEncoder.encode(JSON.stringify([sub.endpoint,sub.keys.p256dh,sub.keys.auth])))));
}
type Proof={nonce:string;ciphertext:string};
export async function sealProof(config:Configuration,owner:string,origin:string,input:unknown,now:number){
 const subscription=await normalizeSubscription(input,now);if(!subscription)throw new ApiError(400,"Subscription invalid or push provider not supported.");
 const deviceId=await fingerprint(subscription),expires= Math.min(now+PROOF_TTL,subscription.expirationTime??now+PROOF_TTL);
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:proofAad(owner,origin,config.publicKey)},config.vaultKey,proofEncoder.encode(JSON.stringify({v:1,issued:now,expires,deviceId,subscription})));
 return {proof:{nonce:base64url(iv),ciphertext:base64url(new Uint8Array(bytes))},deviceId,expires};
}
async function openProof(config:Configuration,owner:string,origin:string,proof:unknown,deviceId:string,now:number){
 try{
  if(!proof||typeof proof!=="object"||Array.isArray(proof)||Object.keys(proof).sort().join(",")!=="ciphertext,nonce")throw Error();
  const p=proof as Proof;
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:decodeUrl(p.nonce,12),additionalData:proofAad(owner,origin,config.publicKey)},config.vaultKey,decodeProofCipher(p.ciphertext));
  const raw=JSON.parse(proofDecoder.decode(plain));
  if(raw.v!==1||!Number.isSafeInteger(raw.issued)||!Number.isSafeInteger(raw.expires)||raw.issued>now||raw.expires<=now||raw.expires-raw.issued>PROOF_TTL||raw.expires<=raw.issued||raw.deviceId!==deviceId)throw Error();
  const sub=await normalizeSubscription(raw.subscription,now);if(!sub||await fingerprint(sub)!==deviceId)throw Error();return sub;
 }catch{throw new ApiError(409,"Enrollment expired or does not match this browser. Connect again.")}
}
/** Single owner only. Best-effort local isolate rate limit, never a distributed quota. */
export class IsolateRateLimit {
 private timestamps:number[]=[];
 next(now:number){
  this.timestamps=this.timestamps.filter(t=>t>now-PROOF_DAY);
  return Math.max(0,...this.timestamps.map(t=>t+PROOF_GAP),this.timestamps.length>=PROOF_LIMIT?Math.min(...this.timestamps)+PROOF_DAY:0);
 }
 claim(now:number){if(this.next(now)>now)return false;this.timestamps.push(now);return true;}
}
const apiJson=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
async function readApiBody(request:Request){
 if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/json")throw new ApiError(415,"JSON is required.");
 const reader=request.body?.getReader();if(!reader)throw new ApiError(400,"Invalid request.");
 let n=0,text="";const decoder=new TextDecoder();
 try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>8192){await reader.cancel();throw new ApiError(413,"Request too large.");}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();const x=JSON.parse(text);if(!x||typeof x!=="object"||Array.isArray(x))throw Error();return x;}
 catch(e){if(e instanceof ApiError)throw e;throw new ApiError(400,"Invalid request.");}
}
export function createStatelessApi(opts:{config:Configuration|null;owner:string|null;limiter:IsolateRateLimit;fetcher:(request:Request)=>Promise<Response>;now?:()=>number}){
 return async(request:Request):Promise<Response>=>{
  try{
   const {owner,config,limiter,fetcher}=opts;const now=(opts.now??Date.now)(),u=new URL(request.url);
   if(request.method==="GET"&&u.pathname==="/api/status")return apiJson({authorized:!!owner,configured:!!owner&&!!config,publicKey:owner?config?.publicKey??null:null,nextTestAt:owner?limiter.next(now):0});
   if(request.method!=="POST"||!["/api/enroll","/api/test"].includes(u.pathname))return apiJson({error:"Not found."},404);
   if(!owner)return apiJson({error:"Sign in with the authorized demo account."},403);
   if(!config)return apiJson({error:"Remote Web Push is not configured."},503);
   if(u.protocol!=="https:"||request.headers.get("origin")!==u.origin||request.headers.get("x-push-action")!=="test-pwa"||request.headers.get("sec-fetch-site")==="cross-site")return apiJson({error:"Origin rejected."},403);
   const body=await readApiBody(request),keys=Object.keys(body).sort().join(",");
   if(u.pathname==="/api/enroll"&&keys==="subscription")return apiJson(await sealProof(config,owner,u.origin,body.subscription,now));
   if(u.pathname==="/api/test"&&keys==="deviceId,proof"&&typeof body.deviceId==="string"&&/^[A-Za-z0-9_-]{43}$/.test(body.deviceId)){
    const sub=await openProof(config,owner,u.origin,body.proof,body.deviceId,now);
    if(!limiter.claim(now))return apiJson({error:"Wait before sending another test.",nextTestAt:limiter.next(now)},429);
    const out=await sendGenericPush({subscription:sub,vapid:config.vapid,now,fetcher,current:()=>true});
    return apiJson({result:out.status==="retry"?"provider_limited":out.status,nextTestAt:limiter.next(now)});
   }
   return apiJson({error:"Invalid request."},400);
  }catch(e){if(e instanceof ApiError)return apiJson({error:e.message},e.status);return apiJson({error:"Service temporarily unavailable."},503);}
 };
}
