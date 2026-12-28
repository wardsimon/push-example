import test from "node:test";
import assert from "node:assert/strict";
import {subscriptionFingerprint,validPushReceipt,readPushReceipt} from "../public/push-browser.js";
import {fingerprint} from "../src/stateless.ts";
const key=Buffer.concat([Buffer.from([4]),Buffer.alloc(64,7)]).toString("base64url"),auth=Buffer.alloc(16,3).toString("base64url");
const raw={endpoint:"https://web.push.apple.com/SyntheticExampleEndpoint12345",expirationTime:null,keys:{p256dh:key,auth}};
test("browser fingerprint matches stateless proof format; expiry ignored, endpoint/key changes detected",async()=>{
 const subscription={...raw,toJSON(){return this}};const a=await subscriptionFingerprint(subscription),b=await fingerprint(raw);
 assert.equal(a,b);assert.equal(await subscriptionFingerprint({...subscription,expirationTime:Date.now()+60_000}),a);
 assert.notEqual(await subscriptionFingerprint({...subscription,endpoint:subscription.endpoint+"x"}),a);
 assert.notEqual(await subscriptionFingerprint({...subscription,keys:{...subscription.keys,auth:Buffer.alloc(16,5).toString("base64url")}}),a);
});
test("only fixed receipt states and timestamps are accepted",()=>{
 const value={type:"push-studio-receipt",state:"display-requested",at:Date.now()};
 assert.equal(validPushReceipt(value),true);assert.equal(validPushReceipt({...value,extra:"private"}),false);
 assert.equal(validPushReceipt({...value,state:"anything"}),false);assert.equal(validPushReceipt({...value,at:Number.MAX_SAFE_INTEGER}),false);
});
test("receipt read verifies active controller; null and old worker cases don't imply delivery",async()=>{
 const receipt={type:"push-studio-receipt",state:"display-requested",at:Date.now()};
 const active={postMessage(message:any,ports:any[]){ports[0].postMessage({type:message.type,receipt})}};
 assert.deepEqual(await readPushReceipt({active},active),{available:true,receipt});
 assert.deepEqual(await readPushReceipt({active},{}),{available:false,receipt:null});
 const restarted={postMessage(message:any,ports:any[]){ports[0].postMessage({type:message.type,receipt:null})}};
 assert.deepEqual(await readPushReceipt({active:restarted},restarted),{available:true,receipt:null});
});
