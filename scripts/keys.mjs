// Creates fresh example-only keys. Never reuse another application's private key.
import { randomBytes } from "node:crypto";
const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
const privateJwk=await crypto.subtle.exportKey("jwk",pair.privateKey);
const publicRaw=await crypto.subtle.exportKey("raw",pair.publicKey);
console.log("PUSH_ENABLED=true\nPUSH_VAPID_PUBLIC_KEY="+Buffer.from(publicRaw).toString("base64url"));
console.log("PUSH_VAPID_PRIVATE_JWK="+JSON.stringify(privateJwk));
console.log("PUSH_VAULT_KEY="+randomBytes(32).toString("base64url"));
console.log("PUSH_VAPID_CONTACT=https://example.com/contact");
