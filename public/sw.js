self.addEventListener("push",event=>{
 let message;try{message=event.data?.json()}catch{return}
 if(message?.v!==1||message?.type!=="test-notification")return;
 event.waitUntil(self.registration.showNotification("Push Studio",{body:"Your test notification arrived.",icon:"/icon-192.png",tag:"push-demo-test",data:{path:"/"}}));
});
self.addEventListener("notificationclick",event=>{event.notification.close();event.waitUntil((async()=>{const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});const existing=clients.find(c=>new URL(c.url).origin===self.location.origin);if(existing)return existing.focus();return self.clients.openWindow("/");})());});
