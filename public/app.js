import {decodePublicKey,matchingApplicationKey,serializeBrowserSubscription} from "./push-browser.js";
const $=id=>document.getElementById(id);
let status=null,registration=null,busy=false,enrollment=null,workerIssue=false;
const receiptStates={received:'Push arrived at the browser.', 'display-requested':'Push arrived; notification display request succeeded.', 'display-failed':'Push arrived, but the notification display request failed.', 'invalid-payload':'Push arrived, but its payload was not valid for this demo.'};
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
 const data=event.data;
 if(event.source!==registration?.active||data?.type!=='push-studio-receipt'||!Object.hasOwn(receiptStates,data.state)||!Number.isFinite(data.at))return;
 $('receipt').textContent=receiptStates[data.state]+' · '+new Date(data.at).toLocaleTimeString();
});
const supported=()=>isSecureContext&&"serviceWorker" in navigator&&"Notification" in window&&"PushManager" in window;
const notify=message=>{$('feedback').textContent=message};
async function api(path,data){
 const response=await fetch("/api/"+path,{cache:"no-store",credentials:"same-origin",...(data?{method:"POST",headers:{"Content-Type":"application/json","X-Push-Action":"test-pwa"},body:JSON.stringify(data)}:{})});
 const result=await response.json();if(!response.ok){if(response.status===403||response.status===409)enrollment=null;if(status&&result.nextTestAt)status.nextTestAt=result.nextTestAt;throw Error(result.error||"Request failed.");}return result;
}
async function deviceId(sub){
 const raw=serializeBrowserSubscription(sub);const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([raw.endpoint,raw.keys.p256dh,raw.keys.auth]))));
 return btoa(String.fromCharCode(...digest)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
async function connected(){
 if(!registration||!enrollment||Date.now()>=enrollment.expires||!status?.publicKey)return false;
 const sub=await registration.pushManager.getSubscription();
 return !!sub&&matchingApplicationKey(sub.options.applicationServerKey,decodePublicKey(status.publicKey))&&await deviceId(sub)===enrollment.deviceId;
}
async function paint(){
 const permission=supported()?Notification.permission:'Unsupported';const local=await connected().catch(()=>false);
 if(enrollment&&Date.now()>=enrollment.expires)enrollment=null;
 $('server').textContent=status?.authorized?(status.configured?"Configured":"Not configured"):"Owner sign-in required";
 $('permission').textContent=permission==='granted'?'Allowed':permission==='denied'?'Blocked':permission==='default'?'Not requested':permission;
 $('enrollment').textContent=local?'Connected':workerIssue?'Worker unavailable':'Not enrolled';
 $('status-title').textContent=local?'Ready to send':status?.authorized?'Notification setup':'Explore the demonstration';
 $('status-detail').textContent=!status?.authorized?'Simulation is public. Real Web Push is restricted to the demo owner.':!status?.configured?'Configure fresh server keys to enable testing.':!supported()?'Web Push is unavailable in this browser. You can still simulate.':workerIssue?'Service worker could not start. Simulation remains available.':permission==='denied'?'Notifications are blocked. Change permission in browser settings.':local?'Enrollment expires at '+new Date(enrollment?.expires??0).toLocaleTimeString()+'.':'Connect this browser to send a real test.';
 $('dot').classList.toggle('ready',local);
 $('signin').hidden=!!status?.authorized;
 $('subscribe').disabled=busy||!supported()||!registration||!status?.configured||permission==='denied'||local;
 const hasSubscription=registration?!!await registration.pushManager.getSubscription().catch(()=>null):false;
 $('unsubscribe').disabled=busy||(!enrollment&&!hasSubscription);
 $('send').disabled=busy||!local||!status?.configured||status.nextTestAt>Date.now();
 $('send').textContent=status?.nextTestAt>Date.now()?'Test available after '+new Date(status.nextTestAt).toLocaleTimeString():'Send test notification';
 $('local-test').disabled=busy||!registration?.active||!status?.authorized||permission!=='granted';$('simulate').disabled=busy;$('refresh').disabled=busy;
}
async function load(){
 const oldKey=status?.publicKey;
 status=await api("status");
 if(!status.authorized||!status.configured||oldKey&&oldKey!==status.publicKey)enrollment=null;
 if(supported()&&!registration){
  try{await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});registration=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker did not activate.')),5000))]);workerIssue=false;}catch{workerIssue=true;}
 }
}
async function run(fn){if(busy)return;busy=true;for(const id of ['refresh','subscribe','unsubscribe','send','local-test','simulate'])$(id).disabled=true;notify('');try{await fn();}catch(e){notify(e.message||'Could not complete this action.');}finally{busy=false;await paint();}}
$('refresh').onclick=()=>run(load);
$('subscribe').onclick=()=>run(async()=>{
 if(await Notification.requestPermission()!=='granted')throw Error('Notifications were not allowed.');
 const key=decodePublicKey(status.publicKey);let sub=await registration.pushManager.getSubscription();
 if(sub&&!matchingApplicationKey(sub.options.applicationServerKey,key)){await sub.unsubscribe();sub=null;}
 sub??=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 enrollment=await api("enroll",{subscription:serializeBrowserSubscription(sub)});notify('Device connected. Enrollment is valid for up to 15 minutes.');
});
$('unsubscribe').onclick=()=>run(async()=>{
 enrollment=null;let sub=await registration?.pushManager.getSubscription();
 if(sub&&!(await sub.unsubscribe()))throw Error('Enrollment cleared, but browser unsubscribe was not confirmed. Use browser settings.');
 $('latest').textContent='No test sent yet.';notify('Enrollment removed. Browser permission remains unchanged.');
});
$('send').onclick=()=>run(async()=>{
 if(!await connected())throw Error('Reconnect this browser before sending.');
 const result=await api("test",{proof:enrollment.proof,deviceId:enrollment.deviceId});
 status.nextTestAt=result.nextTestAt;
 const messages={accepted:'Push provider accepted the test. Check your device; OS visibility is not verified.',expired:'Provider says subscription expired. Remove enrollment and connect again.',rejected:'Push provider rejected the test.',unknown:'Delivery outcome unknown. No automatic retry.',provider_limited:'Push provider rate-limited the test.',cancelled:'Test cancelled.'};
 $('latest').textContent=(messages[result.result]??'Unknown result.')+' · '+new Date().toLocaleTimeString();notify('Remote Web Push test finished.');
 if(result.result==='expired'){enrollment=null;await (await registration.pushManager.getSubscription())?.unsubscribe();}
});
$('local-test').onclick=()=>run(async()=>{
 if(!status?.authorized||!registration?.active||Notification.permission!=='granted')throw Error('Connect the device and allow notifications first.');
 try{
  await registration.showNotification('Push Studio · local test',{body:'Local notification test; no push provider involved.',icon:'/icon-192.png',tag:'push-local-test',renotify:true,data:{path:'/'}});
  const visible=await registration.getNotifications({tag:'push-local-test'}).catch(()=>[]);
  $('local-receipt').textContent='Display request succeeded'+(visible.length?'; browser reports a notification is present':'')+'. Check your OS notification center.';
 }catch{$('local-receipt').textContent='Browser rejected the display request.';}
});
$('simulate').onclick=()=>run(async()=>{$('latest').textContent='Simulated delivery · '+new Date().toLocaleTimeString();notify('Example result only. No push provider contacted and no device notification sent.');});
run(load);
setInterval(()=>{if(!busy)void paint()},1000);
