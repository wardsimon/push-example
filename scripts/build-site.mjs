import {stripTypeScriptTypes} from 'node:module';
import {readFile,writeFile,mkdir,readdir,rm,cp} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const files=['app.js','apple-touch-icon.png','icon-192.png','icon-512.png','icon.svg','index.html','manifest.webmanifest','push-browser.js','style.css','sw.js'];
if(JSON.stringify((await readdir(new URL('public/',root))).sort())!==JSON.stringify(files.sort()))throw Error('Unexpected public asset');
const types={js:'text/javascript; charset=utf-8',png:'image/png',svg:'image/svg+xml',html:'text/html; charset=utf-8',webmanifest:'application/manifest+json',css:'text/css; charset=utf-8'};
const assets={};for(const name of files)assets['/'+name]={mime:types[name.split('.').at(-1)],base64:(await readFile(new URL('public/'+name,root))).toString('base64')};
const units=['src/transport.ts','src/configuration.ts','src/stateless.ts','worker/index.ts'];
let output='';for(const file of units){
 let source=await readFile(new URL(file,root),'utf8');
 source=source.replace(/^import[^\n]+;\n/gm,'');
 if(file==='worker/index.ts')source=source.replace('/* SITE_ASSET_MAP */{}',JSON.stringify(assets));
 output+='\n'+stripTypeScriptTypes(source,{mode:'transform'})+'\n';
}
const dist=new URL('dist/',root);await rm(dist,{recursive:true,force:true});await mkdir(new URL('server/',dist),{recursive:true});await writeFile(new URL('server/index.js',dist),output);
try{const raw=await readFile(new URL('.openai/hosting.json',root));const manifest=JSON.parse(raw);if(!manifest.project_id||manifest.static)throw Error('Expected registered non-static hosting manifest');await mkdir(new URL('.openai/',dist),{recursive:true});await writeFile(new URL('.openai/hosting.json',dist),raw)}catch(e){if(e.code!=='ENOENT')throw e;console.warn('No registered hosting manifest; built local test artifact only.')}
