import {decodePublicKey,matchingApplicationKey,serializeBrowserSubscription,subscriptionFingerprint,receiptStates,validPushReceipt,readPushReceipt} from "./push-browser.js";
const $=id=>document.getElementById(id);
let status=null,registration=null,busy=false,enrollment=null,workerIssue=false;
let lastReceiptAt=0;
function renderReceipt(data){
 if(!validPushReceipt(data)||data.at<lastReceiptAt)return;
 lastReceiptAt=data.at;$('receipt').textContent=receiptStates[data.state]+' · '+new Date(data.at).toLocaleTimeString();
}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',event=>{
 const data=event.data;
 if(event.source!==registration?.active||event.source!==navigator.serviceWorker.controller)return;
 renderReceipt(data);
});
const supported=()=>isSecureContext&&"serviceWorker" in navigator&&"Notification" in window&&"PushManager" in window;
const notify=message=>{$('feedback').textContent=message};
async function api(path,data){
 const response=await fetch("/api/"+path,{cache:"no-store",credentials:"same-origin",...(data?{method:"POST",headers:{"Content-Type":"application/json","X-Push-Action":"test-pwa"},body:JSON.stringify(data)}:{})});
 const result=await response.json();if(!response.ok){if(response.status===403||response.status===409)enrollment=null;if(status&&result.nextTestAt)status.nextTestAt=result.nextTestAt;throw Error(result.error||"Request failed.");}return result;
}
async function enrollmentMatch(){
 if(!registration||!enrollment||Date.now()>=enrollment.expires||!status?.publicKey)return 'none';
 const sub=await registration.pushManager.getSubscription();
 if(!sub)return 'missing';
 if(sub.options?.applicationServerKey!=null&&!matchingApplicationKey(sub.options.applicationServerKey,decodePublicKey(status.publicKey)))return 'different';
 return await subscriptionFingerprint(sub)===enrollment.deviceId?'matched':'different';
}
async function connected(){return await enrollmentMatch()==='matched';}
async function paint(){
 const permission=supported()?Notification.permission:'Unsupported';const match=await enrollmentMatch().catch(()=>'unavailable'),local=match==='matched';
 if(enrollment&&Date.now()>=enrollment.expires)enrollment=null;
 $('server').textContent=status?.authorized?(status.configured?"Configured":"Not configured"):"Owner sign-in required";
 $('permission').textContent=permission==='granted'?'Allowed':permission==='denied'?'Blocked':permission==='default'?'Not requested':permission;
 $('enrollment').textContent=local?'Matches this browser':match==='different'?'Different subscription':match==='missing'?'Subscription missing':match==='unavailable'||workerIssue?'Check unavailable':'Not enrolled';
 $('status-title').textContent=local?'Ready to send':status?.authorized?'Notification setup':'Explore the demonstration';
 $('status-detail').textContent=!status?.authorized?'Simulation is public. Real Web Push is restricted to the demo owner.':!status?.configured?'Configure fresh server keys to enable testing.':!supported()?'Web Push is unavailable in this browser. You can still simulate.':workerIssue?'Service worker could not start. Simulation remains available.':permission==='denied'?'Notifications are blocked. Change permission in browser settings.':local?'Enrollment expires at '+new Date(enrollment?.expires??0).toLocaleTimeString()+'.':'Connect this browser to send a real test.';
 $('dot').classList.toggle('ready',local);
 $('signin').hidden=!!status?.authorized;
 $('subscribe').disabled=busy||!supported()||!registration||!status?.configured||permission==='denied'||local;
 const hasSubscription=registration?!!await registration.pushManager.getSubscription().catch(()=>null):false;
 $('unsubscribe').disabled=busy||(!enrollment&&!hasSubscription);
 $('send').disabled=busy||!local||!status?.configured||status.nextTestAt>Date.now();
 $('send').textContent=status?.nextTestAt>Date.now()?'Test available after '+new Date(status.nextTestAt).toLocaleTimeString():'Send test notification';
 $('local-test').disabled=busy||!registration?.active||!status?.authorized||permission!=='granted';$('check-receipt').disabled=busy||!registration?.active||!status?.authorized;$('simulate').disabled=busy;$('refresh').disabled=busy;
}
async function load(){
 const oldKey=status?.publicKey;
 status=await api("status");
 if(!status.authorized||!status.configured||oldKey&&oldKey!==status.publicKey)enrollment=null;
 if(supported()&&!registration){
  try{await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});registration=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('Service worker did not activate.')),5000))]);workerIssue=false;}catch{workerIssue=true;}
 }
}
async function run(fn){if(busy)return;busy=true;for(const id of ['refresh','subscribe','unsubscribe','send','local-test','check-receipt','simulate'])$(id).disabled=true;notify('');try{await fn();}catch(e){notify(e.message||'Could not complete this action.');}finally{busy=false;await paint();}}
$('refresh').onclick=()=>run(load);
$('subscribe').onclick=()=>run(async()=>{
 if(await Notification.requestPermission()!=='granted')throw Error('Notifications were not allowed.');
 const key=decodePublicKey(status.publicKey);let sub=await registration.pushManager.getSubscription();
 if(sub&&sub.options?.applicationServerKey!=null&&!matchingApplicationKey(sub.options.applicationServerKey,key))throw Error('Remove the old browser subscription before connecting again.');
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
  await registration.showNotification('Push Studio · local test',{body:'Local notification test; no push provider involved.',icon:'/icon-192.png',tag:'push-local-test',renotify:true});
  const visible=typeof registration.getNotifications==='function'?await registration.getNotifications({tag:'push-local-test'}).catch(()=>[]):[];
  $('local-receipt').textContent='Display request succeeded'+(visible.length?'; browser reports a notification is present':'')+'. Check your OS notification center.';
 }catch{$('local-receipt').textContent='Browser rejected the display request.';}
});
$('check-receipt').onclick=()=>run(async()=>{
 if(!status?.authorized||!registration?.active)return;
 const r=await readPushReceipt(registration,navigator.serviceWorker.controller);
 if(r.receipt)renderReceipt(r.receipt);
 else if(!lastReceiptAt)$('receipt').textContent=r.available?'No receipt in the current worker. A restart may clear it.':'Browser receipt unavailable. Reopen this app and try again.';
 else notify(r.available?'Worker has no newer receipt; the earlier page result is retained.':'Current worker unavailable; the earlier page result is retained.');
});
$('simulate').onclick=()=>run(async()=>{$('simulation-receipt').textContent='Simulation only · '+new Date().toLocaleTimeString();notify('Simulation finished. No remote request.');});
run(load);
setInterval(()=>{if(!busy)void paint()},1000);
