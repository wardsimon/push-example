import {configure} from "../src/configuration.ts";
import {createStatelessApi,IsolateRateLimit} from "../src/stateless.ts";
type Env=Record<string,string|undefined>;
const siteLimiter=new IsolateRateLimit();
const siteAssets:Record<string,{mime:string;base64:string}>=/* SITE_ASSET_MAP */{};
/** Only valid behind Sites ingress; never run on an untrusted proxy. */
export function trustedSiteOwner(request:Request,env:Env){
 const id=request.headers.get("oai-authenticated-user-id"),email=request.headers.get("oai-authenticated-user-email"),allowed=env.PUSH_OWNER_EMAIL;
 if(!id||id.length>256||/[\x00-\x20\x7f]/.test(id)||!email||!allowed||email!==allowed)return null;
 return id;
}
/** Per-document nonce lets the hosting edge authorize its generated challenge
 * script without admitting arbitrary inline JavaScript. Other resources keep
 * the original strict policy. Never cache the HTML or nonce. */
export function assetCsp(html:boolean){
 const nonce=html?btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))):null;
 return "default-src 'self'; script-src 'self'"+(nonce?" 'nonce-"+nonce+"'":"")+"; style-src 'self'; worker-src 'self'; img-src 'self'; manifest-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'";
}
export function createWorker(fetcher:(request:Request)=>Promise<Response>=(r)=>fetch(r),limiter=siteLimiter){
 return {async fetch(request:Request,env:Env){
  const u=new URL(request.url);
  if(u.pathname.startsWith("/api/")){
   const owner=trustedSiteOwner(request,env),config=owner?await configure(env):null;
   return createStatelessApi({owner,config,limiter,fetcher})(request);
  }
  if(!["GET","HEAD"].includes(request.method))return new Response("Not found",{status:404});
  const key=u.pathname==="/"?"/index.html":u.pathname,asset=Object.hasOwn(siteAssets,key)?siteAssets[key]:null;
  if(!asset)return new Response("Not found",{status:404});
  const headers={"Content-Type":asset.mime,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":assetCsp(asset.mime.startsWith("text/html"))};
  return new Response(request.method==="HEAD"?null:Uint8Array.from(atob(asset.base64),s=>s.charCodeAt(0)),{headers});
 }};
}
export default createWorker();
