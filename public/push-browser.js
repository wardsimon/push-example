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

