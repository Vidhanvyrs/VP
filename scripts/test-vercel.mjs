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
