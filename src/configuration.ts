import {base64url,decodeUrl,validContact,vapidAuthorization,type PushVapid} from "./transport.ts";
export type Configuration={vapid:PushVapid;publicKey:string;vaultKey:CryptoKey};
export async function configure(env:Record<string,string|undefined>):Promise<Configuration|null>{
 if(env.PUSH_ENABLED!=="true")return null;
 try{
   const j=JSON.parse(env.PUSH_VAPID_PRIVATE_JWK??"") as JsonWebKey;
   if(j.kty!=="EC"||j.crv!=="P-256"||!validContact(env.PUSH_VAPID_CONTACT))return null;
   const raw=new Uint8Array(65);raw[0]=4;raw.set(decodeUrl(j.x,32),1);raw.set(decodeUrl(j.y,32),33);
   const publicKey=base64url(raw);
   if(publicKey!==env.PUSH_VAPID_PUBLIC_KEY||j.d===env.PUSH_VAULT_KEY)return null;
   const vapid={privateJwk:j,contact:env.PUSH_VAPID_CONTACT};
   await vapidAuthorization(vapid,new URL("https://fcm.googleapis.com/wp/fixture-validation-only"),Date.now());
   const vaultKey=await crypto.subtle.importKey("raw",decodeUrl(env.PUSH_VAULT_KEY,32),"AES-GCM",false,["encrypt","decrypt"]);
   return {vapid,publicKey,vaultKey};
 }catch{return null;}
}
