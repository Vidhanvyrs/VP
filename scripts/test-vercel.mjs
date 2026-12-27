import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {seal,unseal,identity,authRoute} from '../src/auth.js';
import {database,bucket} from '../src/storage.js';
import {createApp} from '../src/index.js';
const config={APP_ORIGIN:'https://shop.example.com',ADMIN_OWNER_EMAIL:'owner@gmail.com',SESSION_SECRET:'the-local-test-secret-is-more-than-32-bytes',GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret'};
const session=seal({type:'session',sub:'account-1',email:'owner@gmail.com',exp:Date.now()+100000},config.SESSION_SECRET);
test('signed sessions; untrusted proxy headers, expiry and tampering rejected',()=>{
 const req=(headers={})=>new Request(config.APP_ORIGIN+'/admin/',{headers});
 assert.equal(identity(req({'oai-authenticated-user-email':'owner@gmail.com','oai-authenticated-user-id':'fake'}),config),null);
 assert.equal(identity(req({cookie:'__Host-vp_session='+session}),config).owner,true);
 assert.equal(identity(req({cookie:'__Host-vp_session='+session+'x'}),config),null);
 assert.equal(unseal(seal({type:'session',exp:Date.now()-1},config.SESSION_SECRET),config.SESSION_SECRET),null);
});
test('OAuth uses a state, nonce, PKCE and fixed callback; mismatched state denied',async()=>{
 const start=await authRoute(new Request(config.APP_ORIGIN+'/auth/login'),config);assert.equal(start.status,303);
 const redirect=new URL(start.headers.get('location'));assert.equal(redirect.hostname,'accounts.google.com');assert.equal(redirect.searchParams.get('redirect_uri'),config.APP_ORIGIN+'/auth/callback');
 for(const k of ['state','nonce','code_challenge'])assert(redirect.searchParams.get(k));
 const cookie=start.headers.getSetCookie()[0].split(';')[0];assert(start.headers.getSetCookie()[0].includes('HttpOnly; Secure; SameSite=Lax'));
 const bad=await authRoute(new Request(config.APP_ORIGIN+'/auth/callback?code=fake&state=wrong',{headers:{cookie}}),config);assert.equal(bad.status,400);
 assert.equal((await authRoute(new Request(config.APP_ORIGIN+'/auth/logout',{method:'POST',headers:{origin:'https://evil.example'}}),config)).status,403);
 const out=await authRoute(new Request(config.APP_ORIGIN+'/auth/logout',{method:'POST',headers:{origin:config.APP_ORIGIN}}),config);assert.equal(out.status,303);assert(out.headers.getSetCookie()[0].includes('Max-Age=0'));
});
test('Vercel HTTP bridge serves catalogue and authenticated admin only',async()=>{
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));
 const client={async execute({sql:q,args}){const stmt=sql.prepare(q);if(/^SELECT|RETURNING/i.test(q)||/ RETURNING /i.test(q))return {rows:stmt.all(...args),rowsAffected:0};const r=stmt.run(...args);return {rows:[],rowsAffected:Number(r.changes)}}};
 const DB=database(client),objects=new Map();
 const BUCKET=bucket({async put(k,b,o){objects.set(k,{bytes:new Uint8Array(b),type:o.contentType})},async head(k){const obj=objects.get(k);if(!obj){const e=new Error('missing');e.name='BlobNotFoundError';throw e;}return {contentType:obj.type}},async get(k){const obj=objects.get(k);return obj?{stream:new Blob([obj.bytes]).stream(),blob:{contentType:obj.type}}:null;}});
 const env={DB,BUCKET,AUTH:req=>identity(req,config)};
 const app=createApp({environment:()=>env,authenticate:req=>authRoute(req,config)});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const origin='http://127.0.0.1:'+server.address().port,httpsOrigin=origin.replace('http:','https:'),cookie='__Host-vp_session='+session;
  const get=(path,opts={})=>fetch(origin+path,opts);
  const shop=await get('/product/');assert.equal(shop.status,200);assert.equal(((await shop.text()).match(/class="shop-card"/g)||[]).length,18);
  assert.equal((await get('/admin/',{headers:{'oai-authenticated-user-email':'owner@gmail.com','oai-authenticated-user-id':'fake'}})).status,403);
  const admin=await get('/admin/',{headers:{cookie}});assert.equal(admin.status,200);assert((await admin.text()).includes('Website content manager'));
  const boot=await get('/api/admin/bootstrap',{headers:{cookie}});assert.equal(boot.status,200);assert.equal((await boot.json()).products.length,18);
  const form=new FormData();form.append('image',new Blob([readFileSync('web/assets/vp-logo.png')],{type:'image/png'}),'image.png');
  const upload=await get('/api/admin/upload',{method:'POST',headers:{cookie,origin:httpsOrigin},body:form});assert.equal(upload.status,201);const {url}=await upload.json();
  assert.equal((await get(url)).status,404);assert.equal((await get(url,{headers:{cookie}})).status,200);
 }finally{await new Promise(r=>server.close(r));sql.close();}
});

test('zero-credential Vercel deployment: full public storefront; no writes or impersonation',async()=>{
 const {createEnvironment}=await import('../src/index.js');
 const env=createEnvironment({});
 assert.equal(env.CATALOG_ONLY,true);
 assert.equal(createEnvironment({TURSO_DATABASE_URL:'libsql://example.turso.io'}).CATALOG_ONLY,true);
 const app=createApp({environment:()=>env});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const origin='http://127.0.0.1:'+server.address().port,httpsOrigin=origin.replace('http:','https:'),get=(path,opts)=>fetch(origin+path,opts);
  const home=await get('/');assert.equal(home.status,200);assert((await home.text()).includes('Make your<br>ideas <em>stand out.</em>'));
  const shop=await get('/product/');assert.equal(shop.status,200);assert.equal(((await shop.text()).match(/class="shop-card"/g)||[]).length,18);
  for(let id=1;id<=18;id++){const p=await get('/product/'+id+'/');assert.equal(p.status,200);const html=await p.text();assert(html.includes('wa.me/919928006520')&&html.includes('Add to quote bag'));}
  assert.equal((await get('/cart/')).status,200);const catalog=await get('/assets/catalog-data.js');assert.equal(catalog.status,200);assert((await catalog.text()).includes('VP_PRODUCTS'));
  for(const path of ['/assets/base.css','/assets/store.js','/assets/flex.webp'])assert.equal((await get(path)).status,200);
  const admin=await get('/admin/',{headers:{cookie:'__Host-vp_session='+session,'oai-authenticated-user-email':'owner@gmail.com'}});assert.equal(admin.status,503);assert((await admin.text()).includes('Admin setup pending'));
  assert.equal((await get('/api/admin/bootstrap')).status,503);assert.equal((await get('/api/admin/products',{method:'POST',headers:{origin:httpsOrigin,'content-type':'application/json'},body:'{}'})).status,503);
  assert.equal((await get('/auth/login')).status,503);
  const event=await get('/api/analytics/event',{method:'POST',headers:{origin:httpsOrigin,'content-type':'application/json'},body:JSON.stringify({type:'home_view'})});assert.equal(event.status,200);assert.deepEqual(await event.json(),{ok:true,recorded:false});
  assert.equal((await get('/media/00000000-0000-0000-0000-000000000000.webp')).status,404);
 }finally{await new Promise(r=>server.close(r));}
});
