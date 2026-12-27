import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {seal,unseal,resolveIdentity,authRoute} from '../src/auth.js';
import {database,bucket} from '../src/storage.js';
import {createApp,createEnvironment} from '../src/index.js';
const secret='test-only-session-secret-longer-than-32-bytes';
const setupCode='test-only-owner-setup-for-integration';
const owner='owner@gmail.com',staff='staff@example.com',password='Example-only-good-password-2026',staffPassword='Staff-example-2026-password',newPassword='New-test-password-2026';
function makeDB(){
 const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));
 const client={async execute({sql:q,args}){const stmt=sql.prepare(q);if(/^SELECT|RETURNING/i.test(q)||/ RETURNING /i.test(q))return {rows:stmt.all(...args),rowsAffected:0};const r=stmt.run(...args);return {rows:[],rowsAffected:Number(r.changes)}}};
 return {sql,DB:database(client)};
}
test('session signature, expiry and tamper protection',()=>{
 const token=seal({type:'password-session',email:owner,version:1,exp:Date.now()+10000},secret);
 assert.equal(unseal(token,secret).email,owner);assert.equal(unseal(token+'x',secret),null);
 assert.equal(unseal(seal({exp:Date.now()-1},secret),secret),null);
});
test('actual HTTP bridge: owner setup, password sign-in, private admin, staff roles, password reset, media and rate limit',async()=>{
 const {sql,DB}=makeDB(),objects=new Map(),config={ADMIN_OWNER_EMAIL:owner,SESSION_SECRET:secret,ADMIN_SETUP_TOKEN_HASH:createHash('sha256').update(setupCode).digest('hex')};
 const BUCKET=bucket({async put(k,b,o){objects.set(k,{bytes:new Uint8Array(b),type:o.contentType})},async head(k){const obj=objects.get(k);if(!obj){const e=new Error('missing');e.name='BlobNotFoundError';throw e;}return {contentType:obj.type}},async get(k){const obj=objects.get(k);return obj?{stream:new Blob([obj.bytes]).stream(),blob:{contentType:obj.type}}:null;}});
 const env={DB,BUCKET,RESOLVE_AUTH:req=>resolveIdentity(req,DB,config)};
 const app=createApp({environment:()=>env,authenticate:req=>authRoute(req,DB,config)});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const origin='http://127.0.0.1:'+server.address().port,httpsOrigin=origin.replace('http:','https:');config.APP_ORIGIN=httpsOrigin;
  const get=(path,opts={})=>fetch(origin+path,{redirect:'manual',...opts});
  const post=(path,body,cookie='',overrideOrigin=httpsOrigin)=>get(path,{method:'POST',headers:{cookie,origin:overrideOrigin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body)});
  const api=(path,body,cookie)=>get('/api/admin'+path,{method:'POST',headers:{cookie,origin:httpsOrigin,'content-type':'application/json'},body:JSON.stringify(body)});
  const cookieFor=r=>r.headers.getSetCookie()[0].split(';')[0];
  const shop=await get('/product/');assert.equal(shop.status,200);assert.equal(((await shop.text()).match(/class="shop-card"/g)||[]).length,18);
  assert.equal((await get('/admin/',{headers:{'oai-authenticated-user-email':owner,'oai-authenticated-user-id':'fake'}})).status,403);
  const loginPage=await get('/auth/login');assert.equal(loginPage.status,200);assert((await loginPage.text()).includes('First-time owner setup'));
  const data={email:owner,code:setupCode,password,confirm:password};
  assert.equal((await post('/auth/setup',{...data,code:'wrong'})).status,403);
  assert.equal((await post('/auth/setup',data,'','https://evil.example')).status,403);
  const setup=await post('/auth/setup',data);assert.equal(setup.status,303);const ownerCookie=cookieFor(setup);
  assert(setup.headers.getSetCookie()[0].includes('HttpOnly; Secure; SameSite=Lax'));
  assert.equal((await post('/auth/setup',data)).status,403);
  assert.equal((await post('/auth/login',{email:owner,password:'wrong'})).status,401);
  assert.equal((await get('/admin/',{headers:{cookie:ownerCookie+'x'}})).status,403);
  const signIn=await post('/auth/login',{email:owner,password});assert.equal(signIn.status,303);
  const csrfForm=await get('/auth/login');const csrfHTML=await csrfForm.text();const csrfToken=csrfHTML.match(/name="_csrf" value="([^"]+)"/)[1];const csrfCookie=cookieFor(csrfForm);
  assert(csrfCookie.startsWith('__Host-vp_csrf='));
  const noOrigin={method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',cookie:csrfCookie,'sec-fetch-site':'same-origin'},body:new URLSearchParams({email:owner,password,_csrf:csrfToken})};
  assert.equal((await get('/auth/login',noOrigin)).status,303);
  const nullOrigin={...noOrigin,headers:{...noOrigin.headers,origin:'null'},body:new URLSearchParams({email:owner,password,_csrf:csrfToken})};
  assert.equal((await get('/auth/login',nullOrigin)).status,303);
  assert.equal((await get('/auth/login',{...nullOrigin,headers:{...nullOrigin.headers,'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await get('/auth/login',{...nullOrigin,headers:{...nullOrigin.headers,cookie:''}})).status,403);
  assert.equal((await get('/auth/login',{...nullOrigin,body:new URLSearchParams({email:owner,password,_csrf:'forged'})})).status,403);

  const admin=await get('/admin/',{headers:{cookie:ownerCookie}});assert.equal(admin.status,200);assert((await admin.text()).includes('Website content manager'));
  const boot=await get('/api/admin/bootstrap',{headers:{cookie:ownerCookie}});assert.equal(boot.status,200);assert.equal((await boot.json()).products.length,18);
  const form=new FormData();form.append('image',new Blob([readFileSync('web/assets/vp-logo.png')],{type:'image/png'}),'image.png');
  const upload=await get('/api/admin/upload',{method:'POST',headers:{cookie:ownerCookie,origin:httpsOrigin},body:form});assert.equal(upload.status,201);const {url}=await upload.json();
  assert.equal((await get(url)).status,404);assert.equal((await get(url,{headers:{cookie:ownerCookie}})).status,200);
  assert.equal((await api('/staff',{action:'add',email:staff},ownerCookie)).status,200);
  assert.equal((await post('/auth/team',{email:staff,current:password,password:staffPassword,confirm:staffPassword},ownerCookie)).status,200);
  const staffSignIn=await post('/auth/login',{email:staff,password:staffPassword});assert.equal(staffSignIn.status,303);const staffCookie=cookieFor(staffSignIn);
  assert.equal((await get('/admin/',{headers:{cookie:staffCookie}})).status,200);
  assert.equal((await api('/staff',{action:'add',email:'other@example.com'},staffCookie)).status,403);
  assert.equal((await post('/auth/team',{email:staff,password,confirm:password,current:staffPassword},staffCookie)).status,403);
  const changed=await post('/auth/password',{current:staffPassword,password:newPassword,confirm:newPassword},staffCookie);assert.equal(changed.status,303);const newStaffCookie=cookieFor(changed);
  assert.equal((await get('/admin/',{headers:{cookie:staffCookie}})).status,403);
  assert.equal((await get('/admin/',{headers:{cookie:newStaffCookie}})).status,200);
  assert.equal((await api('/staff',{action:'remove',email:staff},ownerCookie)).status,200);assert.equal((await get('/admin/',{headers:{cookie:newStaffCookie}})).status,403);
  const stored=sql.prepare('SELECT password_hash FROM admin_credentials WHERE email=?').get(owner);assert(stored.password_hash.startsWith('pbkdf2-sha256:600000:')&&!stored.password_hash.includes(password));
  for(let i=0;i<12;i++)assert.equal((await post('/auth/login',{email:owner,password:'wrong'})).status,401);
  assert.equal((await post('/auth/login',{email:owner,password})).status,429);
  assert.equal((await post('/auth/logout',{},ownerCookie)).status,303);
 }finally{await new Promise(r=>server.close(r));sql.close();}
});
test('zero-credential deployment: full public catalogue; no admin writes',async()=>{
 const env=createEnvironment({});assert.equal(env.CATALOG_ONLY,true);
 const app=createApp({environment:()=>env});const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const origin='http://127.0.0.1:'+server.address().port,httpsOrigin=origin.replace('http:','https:'),get=(path,opts)=>fetch(origin+path,opts);
  const home=await get('/');assert.equal(home.status,200);assert((await home.text()).includes('Make your<br>ideas <em>stand out.</em>'));
  const shop=await get('/product/');assert.equal(shop.status,200);assert.equal(((await shop.text()).match(/class="shop-card"/g)||[]).length,18);
  for(let id=1;id<=18;id++){const p=await get('/product/'+id+'/');assert.equal(p.status,200);const html=await p.text();assert(html.includes('wa.me/919928006520')&&html.includes('Add to quote bag'));}
  assert.equal((await get('/cart/')).status,200);assert.equal((await get('/assets/catalog-data.js')).status,200);
  assert.equal((await get('/admin/')).status,503);assert.equal((await get('/api/admin/bootstrap')).status,503);assert.equal((await get('/auth/login')).status,503);
  const event=await get('/api/analytics/event',{method:'POST',headers:{origin:httpsOrigin,'content-type':'application/json'},body:JSON.stringify({type:'home_view'})});assert.equal(event.status,200);assert.deepEqual(await event.json(),{ok:true,recorded:false});
 }finally{await new Promise(r=>server.close(r));}
});
