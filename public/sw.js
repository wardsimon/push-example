// One volatile generic receipt; never persisted or uploaded.
const TYPE='push-studio-receipt',TAG='push-demo-test',LOCAL='push-local-test';
let lastReceipt=null;
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
const safeWindow=client=>{
 try{const u=new URL(client.url);return u.origin===self.location.origin&&['/','/index.html'].includes(u.pathname)&&!u.search;}catch{return false;}
};
async function receipt(state){
 const entry={type:TYPE,state,at:Date.now()};lastReceipt=entry;
 const clients=await self.clients.matchAll({type:"window",includeUncontrolled:false});
 for(const client of clients)if(safeWindow(client))client.postMessage(entry);
}
self.addEventListener("message",event=>{
 const port=event.ports?.[0],data=event.data;
 if(!port||event.ports.length!==1||!data||typeof data!=='object'||Object.keys(data).length!==1||
    data.type!=='push-studio-receipt-request'||event.source?.type!=='window'||!safeWindow(event.source))return;
 event.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:"window",includeUncontrolled:false});
  if(clients.some(client=>client.id===event.source.id&&safeWindow(client)))port.postMessage({type:data.type,receipt:lastReceipt});
 })());
});
self.addEventListener("push",event=>{
 event.waitUntil((async()=>{
  await receipt("received").catch(()=>{});
  let message;try{message=event.data?.json()}catch{await receipt("invalid-payload").catch(()=>{});return}
  if(!message||typeof message!=='object'||Array.isArray(message)||Object.keys(message).length!==2||message.v!==1||message.type!=="test-notification"){
   await receipt("invalid-payload").catch(()=>{});return;
  }
  try{
   // A fresh generic local tag prevents silent replacement of an earlier test.
   await self.registration.showNotification("Push Studio",{body:"Your test notification arrived.",icon:"/icon-192.png",tag:TAG+'-'+crypto.randomUUID(),renotify:false});
   await receipt("display-requested").catch(()=>{});
  }catch{await receipt("display-failed").catch(()=>{});}
 })());
});
self.addEventListener("notificationclick",event=>{
 const tag=event.notification.tag;
 // Existing notifications retain their behavior after service-worker upgrade.
 if(tag===LOCAL){event.notification.close();return;}
 if(tag!==TAG&&!/^push-demo-test-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(tag))return;
 event.notification.close();
 event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});const existing=clients.find(safeWindow);if(existing)return existing.focus();return self.clients.openWindow("/");})());
});
