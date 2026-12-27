// Receipts are delivered only to open same-origin windows; no server storage.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
async function receipt(state){
 const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
 for(const client of clients)if(new URL(client.url).origin===self.location.origin)
  client.postMessage({type:"push-studio-receipt",state,at:Date.now()});
}
self.addEventListener("push",event=>{
 event.waitUntil((async()=>{
  await receipt("received").catch(()=>{});
  let message;try{message=event.data?.json()}catch{await receipt("invalid-payload").catch(()=>{});return}
  if(message?.v!==1||message?.type!=="test-notification"){await receipt("invalid-payload").catch(()=>{});return;}
  try{
   await self.registration.showNotification("Push Studio",{body:"Your test notification arrived.",icon:"/icon-192.png",tag:"push-demo-test",renotify:true,data:{path:"/"}});
   await receipt("display-requested").catch(()=>{});
  }catch{await receipt("display-failed").catch(()=>{});}
 })());
});
self.addEventListener("notificationclick",event=>{event.notification.close();event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});const existing=clients.find(c=>new URL(c.url).origin===self.location.origin);if(existing)return existing.focus();return self.clients.openWindow("/");})());});
