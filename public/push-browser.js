// Local-only, bounded browser Push API projection. Never log subscription data.
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
function asBytes(value){
 if(value instanceof ArrayBuffer)return new Uint8Array(value)
 if(ArrayBuffer.isView(value))return new Uint8Array(value.buffer,value.byteOffset,value.byteLength)
 throw Error('Invalid binary data')
}
function decode(value,length){
 if(typeof value!=='string'||value.length>128||!/^[-_A-Za-z0-9]+={0,2}$/.test(value))throw Error('Invalid binary data')
 const stripped=value.replace(/=+$/,'')
 const raw=atob(stripped.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(stripped.length/4)*4,'='))
 const bytes=Uint8Array.from(raw,ch=>ch.charCodeAt(0))
 if(bytes.length!==length||encode(bytes)!==stripped||value!==stripped&&value!==stripped.padEnd(Math.ceil(stripped.length/4)*4,'='))throw Error('Invalid binary data')
 return bytes
}
export function decodePublicKey(value){
 const bytes=decode(value,65)
 if(bytes[0]!==4||encode(bytes)!==value)throw Error('Invalid public key')
 return bytes
}
export function matchingApplicationKey(existing,key){
 try{const bytes=asBytes(existing);return bytes.length===key.length&&bytes.every((x,i)=>x===key[i])}
 catch{return false}
}
export function serializeBrowserSubscription(sub){
 if(!sub||typeof sub!=='object')throw Error('Invalid subscription')
 const raw=typeof sub.toJSON==='function'?sub.toJSON():{}
 if(!raw||typeof raw!=='object')throw Error('Invalid subscription')
 const endpoint=raw.endpoint??sub.endpoint,expirationTime=raw.expirationTime??sub.expirationTime??null
 if(typeof endpoint!=='string'||endpoint.length>4096||/\s/.test(endpoint))throw Error('Invalid endpoint')
 const url=new URL(endpoint)
 if(url.protocol!=='https:'||url.username||url.password||url.hash)throw Error('Invalid endpoint')
 if(expirationTime!==null&&(!Number.isSafeInteger(expirationTime)||expirationTime<=Date.now()))throw Error('Expired subscription')
 function key(name,length){
   const supplied=raw.keys?.[name]
   const binary=typeof sub.getKey==='function'?sub.getKey(name):null
   const bytes=binary!=null?asBytes(binary):decode(supplied,length)
   if(bytes.length!==length||name==='p256dh'&&bytes[0]!==4)throw Error('Invalid subscription key')
   return encode(bytes)
 }
 return {endpoint,expirationTime,keys:{p256dh:key('p256dh',65),auth:key('auth',16)}}
}


/** Exact tab-held enrollment match; not a server-side account/device registry. */
export async function subscriptionFingerprint(sub){
 const x=serializeBrowserSubscription(sub);
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([x.endpoint,x.keys.p256dh,x.keys.auth]))));
 return encode(digest);
}
export const receiptStates=Object.freeze({
 received:'Push arrived at the browser.',
 'display-requested':'Push arrived; browser accepted notification request.',
 'display-failed':'Push arrived, but the notification request failed.',
 'invalid-payload':'Push arrived with an invalid demo payload.'
});
export function validPushReceipt(value){
 return !!value&&typeof value==='object'&&Object.keys(value).length===3&&value.type==='push-studio-receipt'&&
  Object.hasOwn(receiptStates,value.state)&&Number.isSafeInteger(value.at)&&value.at>=0&&value.at<=Date.now()+1000;
}
/** Re-read the current worker's volatile receipt. A restart can lose it. */
export async function readPushReceipt(reg,controller){
 if(!controller||controller!==reg?.active||typeof MessageChannel==='undefined')return {available:false,receipt:null};
 const channel=new MessageChannel();let timer;
 try{
  const result=await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('Receipt unavailable')),1500);
   channel.port1.onmessage=e=>resolve(e.data);
   controller.postMessage({type:'push-studio-receipt-request'},[channel.port2]);
  });
  if(!result||Object.keys(result).length!==2||result.type!=='push-studio-receipt-request'||result.receipt!==null&&!validPushReceipt(result.receipt))
   return {available:false,receipt:null};
  return {available:true,receipt:result.receipt};
 }catch{return {available:false,receipt:null};}
 finally{clearTimeout(timer);channel.port1.close();channel.port2.close();}
}
