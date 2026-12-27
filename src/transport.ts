/** Standards-based Web Push transport extracted from verified original source.
 * See RFC 8291, RFC 8292 and RFC 8030. No ambient network or caller payload. */
const enc=new TextEncoder();
export const GENERIC_PUSH_PAYLOAD='{"v":1,"type":"test-notification"}';
const TOPIC="push-demo-test", TTL=600, MAX_ENDPOINT=2048;
export type PushSubscriptionInput={endpoint:string;expirationTime:number|null;keys:{p256dh:string;auth:string}};
export type PushVapid={privateJwk:JsonWebKey;contact:string};
export type PushSendResult={status:"accepted"|"expired"|"rejected"|"unknown"|"cancelled"}|{status:"retry";notBefore:number};
type Fetcher=(request:Request)=>Promise<Response>;
const invalid=()=>new Error("Invalid Web Push configuration");
const safeTime=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=946684800000&&n<4102444800000;
export function base64url(bytes:Uint8Array):string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/gu,"-").replace(/\//gu,"_").replace(/=+$/u,"");
}
export function decodeUrl(value:unknown,bytes:number):Uint8Array<ArrayBuffer> {
  if(typeof value!=="string"||value.length>Math.ceil(bytes*4/3)||!/^[-_A-Za-z0-9]+$/u.test(value))throw invalid();
  const raw=value.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(value.length/4)*4,"=");
  const out=Uint8Array.from(atob(raw),char=>char.charCodeAt(0));
  if(out.length!==bytes||base64url(out)!==value)throw invalid();
  return out;
}
const concat=(...parts:readonly Uint8Array[]):Uint8Array<ArrayBuffer>=>{
  const buf=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));
  let offset=0;for(const part of parts){buf.set(part,offset);offset+=part.length;}return buf;
};
const zero=new Uint8Array([0]);
function utf8(s:string){return enc.encode(s);}
const record=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v);
function exact(t:Record<string,unknown>,keys:readonly string[]){return Object.keys(t).length===keys.length&&keys.every(k=>Object.hasOwn(t,k));}

/** The transport never follows arbitrary endpoints, DNS aliases or redirects.
 * Unknown providers fail closed until operator-reviewed (including Edge WNS).
 * Push URLs are capability secrets, so never include them in errors or logs. */
export function pushEndpoint(value:unknown):URL|null {
  if(typeof value!=="string"||value.length>MAX_ENDPOINT||!/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_:/.-]+$/u.test(value)||
     value.includes("..")||value.includes("//",8))return null;
  try{
    const u=new URL(value);
    if(u.href!==value||u.protocol!=="https:"||u.port||u.username||u.password||u.search||u.hash)return null;
    const token="[A-Za-z0-9_:-]{16,1900}";
    const google=u.hostname==="fcm.googleapis.com"&&new RegExp("^/(?:fcm/send|wp)/"+token+"$","u").test(u.pathname);
    const mozilla=/^updates(?:-[1-9][0-9]{0,3})?\.push\.services\.mozilla\.com$/u.test(u.hostname)&&new RegExp("^/wpush/v[123]/"+token+"$","u").test(u.pathname);
    const apple=u.hostname==="web.push.apple.com"&&new RegExp("^/"+token+"$","u").test(u.pathname);
    return google||mozilla||apple?u:null;
  }catch{return null;}
}
// Fixed categories for an explicit enrollment only. Never include the
// rejected endpoint/hostname, key material, timestamps or exception text.
// The prior endpoint allowlist and canonical key/expiry checks are unchanged.
export type PushSubscriptionIssue="shape"|"endpoint"|"expiry"|"keys";
type SubscriptionInspection={subscription:PushSubscriptionInput;issue:null}|{subscription:null;issue:PushSubscriptionIssue};
const invalidSubscription=(issue:PushSubscriptionIssue):SubscriptionInspection=>({subscription:null,issue});
export async function inspectPushSubscription(input:unknown,now:number):Promise<SubscriptionInspection>{
  if(!safeTime(now)||!record(input)||!exact(input,["endpoint","expirationTime","keys"])||!record(input.keys)||
     !exact(input.keys,["p256dh","auth"]))return invalidSubscription("shape");
  if(!pushEndpoint(input.endpoint))return invalidSubscription("endpoint");
  if(input.expirationTime!==null&&(!safeTime(input.expirationTime)||input.expirationTime<=now))return invalidSubscription("expiry");
  try{
    const publicBytes=decodeUrl(input.keys.p256dh,65);if(publicBytes[0]!==4)return invalidSubscription("keys");
    decodeUrl(input.keys.auth,16);
    // Import checks that the public point is actually on the P-256 curve.
    await crypto.subtle.importKey("raw",publicBytes,{name:"ECDH",namedCurve:"P-256"},false,[]);
    return {subscription:{endpoint:input.endpoint as string,expirationTime:input.expirationTime as number|null,
      keys:{p256dh:input.keys.p256dh as string,auth:input.keys.auth as string}},issue:null};
  }catch{return invalidSubscription("keys");}
}
export async function normalizeSubscription(input:unknown,now:number):Promise<PushSubscriptionInput|null>{
  return (await inspectPushSubscription(input,now)).subscription;
}
async function hkdf(ikm:BufferSource,salt:BufferSource,info:BufferSource,bits:number):Promise<Uint8Array<ArrayBuffer>> {
  const key=await crypto.subtle.importKey("raw",ikm,"HKDF",false,["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info},key,bits));
}
export async function encryptGenericPush(subscription:PushSubscriptionInput):Promise<Uint8Array<ArrayBuffer>> {
  const ua=decodeUrl(subscription.keys.p256dh,65),auth=decodeUrl(subscription.keys.auth,16);
  if(ua[0]!==4)throw invalid();
  const uaKey=await crypto.subtle.importKey("raw",ua,{name:"ECDH",namedCurve:"P-256"},false,[]);
  // Ephemeral message ECDH key is separate from the long-lived VAPID key.
  const key=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  if(!("publicKey" in key)||!("privateKey" in key))throw invalid();
  const raw=await crypto.subtle.exportKey("raw",key.publicKey);
  if(!(raw instanceof ArrayBuffer))throw invalid();
  const publicBytes=new Uint8Array(raw);
  // Web Crypto uses the standard ECDH public property; installed Workers
  // declarations represent this reserved field as $public.
  const ecdh={name:"ECDH",public:uaKey};
  const shared=await crypto.subtle.deriveBits(ecdh,key.privateKey,256);
  const ikm=await hkdf(shared,auth,concat(utf8("WebPush: info"),zero,ua,publicBytes),256);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const cek=await hkdf(ikm,salt,concat(utf8("Content-Encoding: aes128gcm"),zero),128);
  const nonce=await hkdf(ikm,salt,concat(utf8("Content-Encoding: nonce"),zero),96);
  const aead=await crypto.subtle.importKey("raw",cek,"AES-GCM",false,["encrypt"]);
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,tagLength:128},aead,
    concat(utf8(GENERIC_PUSH_PAYLOAD),new Uint8Array([2]))));
  const header=new Uint8Array(21);header.set(salt);
  new DataView(header.buffer).setUint32(16,4096,false);header[20]=publicBytes.length;
  return concat(header,publicBytes,ciphertext);
}
export function validContact(contact:unknown):contact is string {
  if(typeof contact!=="string"||contact.length>200||/[\x00-\x20\x7f\\]/u.test(contact))return false;
  // The operator-provided HTTPS contact avoids putting personal mailbox data
  // in a VAPID JWT; don't accept arbitrary user-derived mailto/contact URLs.
  try{const u=new URL(contact);return u.protocol==="https:"&&u.hostname.includes(".")&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash;}catch{return false;}
}
export async function vapidAuthorization(vapid:PushVapid,endpoint:URL,now:number):Promise<string> {
  if(!vapid||!safeTime(now)||!pushEndpoint(endpoint.href)||!validContact(vapid.contact))throw invalid();
  const j=vapid.privateJwk;
  if(!j||j.kty!=="EC"||j.crv!=="P-256")throw invalid();
  const raw=concat(new Uint8Array([4]),decodeUrl(j.x,32),decodeUrl(j.y,32));
  decodeUrl(j.d,32);
  const privateKey=await crypto.subtle.importKey("jwk",{kty:"EC",crv:"P-256",x:j.x,y:j.y,d:j.d,ext:false},
    {name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const data=base64url(utf8(JSON.stringify({typ:"JWT",alg:"ES256"})))+"."+
    base64url(utf8(JSON.stringify({aud:endpoint.origin,exp:Math.floor(now/1000)+12*3600,sub:vapid.contact})));
  const signature=new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},privateKey,utf8(data)));
  if(signature.length!==64)throw invalid();
  // Check private/public pair before releasing the capability request.
  const pub=await crypto.subtle.importKey("raw",raw,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
  if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pub,signature,utf8(data)))throw invalid();
  return "vapid t="+data+"."+base64url(signature)+", k="+base64url(raw);
}
function retryAt(value:string|null,now:number){
  const requested=value&&/^\d{1,5}$/u.test(value)?now+Number(value)*1000:value?Date.parse(value):NaN;
  if(Number.isFinite(requested)&&requested>now+60*60_000)return null;
  return Math.max(now+15*60_000,Number.isFinite(requested)?requested:0);
}
/** Requires an explicitly injected fetcher and fresh consent/lease fence;
 * ambiguous network outcome is UNKNOWN, never automatic retry. The caller
 * must claim/dedupe and enforce consent/quiet hours in owner storage first. */
export async function sendGenericPush(args:{
  subscription:unknown;vapid:PushVapid|null;now:number;fetcher:Fetcher;
  current:()=>boolean;signal?:AbortSignal
}):Promise<PushSendResult>{
  if(!args.vapid||!safeTime(args.now)||!args.current()||args.signal?.aborted)return {status:"cancelled"};
  const subscription=await normalizeSubscription(args.subscription,args.now);
  if(!subscription)return {status:"rejected"};
  const endpoint=pushEndpoint(subscription.endpoint)!;
  let authorization:string,payload:Uint8Array<ArrayBuffer>;
  try{authorization=await vapidAuthorization(args.vapid,endpoint,args.now);payload=await encryptGenericPush(subscription);}
  catch{return {status:"rejected"};}
  if(!args.current()||args.signal?.aborted)return {status:"cancelled"};
  const signal=args.signal?AbortSignal.any([args.signal,AbortSignal.timeout(10_000)]):AbortSignal.timeout(10_000);
  let response:Response;
  try{response=await args.fetcher(new Request(endpoint.href,{method:"POST",redirect:"manual",signal,
    headers:{Authorization:authorization,"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream",
      TTL:String(TTL),Urgency:"normal",Topic:TOPIC},body:payload}));}
  catch{return {status:"unknown"};}
  // Never surface response bodies, push service receipt URLs or provider errors.
  void response.body?.cancel().catch(()=>{});
  if(!args.current()||args.signal?.aborted)return {status:"cancelled"};
  if(response.status===201||response.status===202)return {status:"accepted"};
  if(response.status===404||response.status===410)return {status:"expired"};
  if(response.status===429||response.status===503){const at=retryAt(response.headers.get("Retry-After"),args.now);return at===null?{status:"rejected"}:{status:"retry",notBefore:at};}
  return {status:"rejected"};
}

