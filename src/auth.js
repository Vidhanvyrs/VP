import {createHmac,randomBytes,createHash,timingSafeEqual,pbkdf2} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(pbkdf2),cookieName='__Host-vp_session',csrfName='__Host-vp_csrf',rounds=600000;
const newVersion=()=>randomBytes(6).readUIntBE(0,6);
const norm=v=>String(v??'').trim().toLowerCase();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const MAC=(data,secret)=>createHmac('sha256',secret).update(data).digest('base64url');
const digest=v=>createHash('sha256').update(v).digest('hex');
const safeEqual=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);};
export function seal(data,secret){const payload=Buffer.from(JSON.stringify(data)).toString('base64url');return payload+'.'+MAC(payload,secret);}
export function unseal(value,secret){if(!value||!secret||value.length>6000)return null;const parts=value.split('.');if(parts.length!==2||!safeEqual(MAC(parts[0],secret),parts[1]))return null;try{const data=JSON.parse(Buffer.from(parts[0],'base64url').toString());return Number.isFinite(data.exp)&&data.exp>Date.now()?data:null;}catch{return null;}}
const readCookie=(req,name)=>req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const cookie=(value,maxAge,name=cookieName)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge;
const common={'Cache-Control':'no-store','Referrer-Policy':'strict-origin-when-cross-origin','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const redirect=(url,cookies=[])=>{const h=new Headers({...common,Location:url});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h});};
function configuration(config){const {APP_ORIGIN,SESSION_SECRET,ADMIN_OWNER_EMAIL,ADMIN_SETUP_TOKEN_HASH}=config;let origin;try{const u=new URL(APP_ORIGIN);if(u.protocol==='https:'&&u.origin===APP_ORIGIN)origin=u.origin;}catch{}if(!origin||!SESSION_SECRET||Buffer.byteLength(SESSION_SECRET)<32||!ADMIN_OWNER_EMAIL)return null;return {origin,secret:SESSION_SECRET,owner:norm(ADMIN_OWNER_EMAIL),setupHash:ADMIN_SETUP_TOKEN_HASH||''};}
function session(req,c){if(!c||new URL(req.url).origin!==c.origin)return null;const s=unseal(readCookie(req,cookieName),c.secret);return s?.type==='password-session'&&typeof s.email==='string'&&Number.isInteger(s.version)?s:null;}
async function credential(DB,email){return DB.prepare('SELECT email,password_hash,version FROM admin_credentials WHERE email=?').bind(email).first();}
async function allowed(DB,email,c){return email===c.owner||!!(await DB.prepare('SELECT email FROM store_admins WHERE email=?').bind(email).first());}
export async function resolveIdentity(req,DB,config=process.env){const c=configuration(config),s=session(req,c);if(!s)return null;const row=await credential(DB,s.email);if(!row||Number(row.version)!==s.version||!(await allowed(DB,s.email,c)))return null;return {id:s.email,email:s.email,owner:s.email===c.owner,version:s.version};}
function signIn(c,email,version){const value=seal({type:'password-session',email,version:Number(version),exp:Date.now()+12*3600000},c.secret);return redirect('/admin/',[cookie(value,43200)]);}
const isPassword=p=>typeof p==='string'&&p.length>=12&&p.length<=256;
export async function hashPassword(password){if(!isPassword(password))throw Error('Use a password of 12 to 256 characters.');const salt=randomBytes(16).toString('hex'),hash=(await derive(password,Buffer.from(salt,'hex'),rounds,32,'sha256')).toString('hex');return 'pbkdf2-sha256:'+rounds+':'+salt+':'+hash;}
async function verifyPassword(password,hash){if(typeof password!=='string'||password.length>256)return false;const match=/^pbkdf2-sha256:600000:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(hash||'');const salt=match?match[1]:'00000000000000000000000000000000';const test=(await derive(password,Buffer.from(salt,'hex'),rounds,32,'sha256')).toString('hex');return !!match&&safeEqual(test,match[2]);}
async function rate(DB,key,seconds,max){const now=Math.floor(Date.now()/1000),start=now-now%seconds;const row=await DB.prepare('INSERT INTO admin_login_limits(bucket,window_start,attempts) VALUES (?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN admin_login_limits.window_start=excluded.window_start THEN admin_login_limits.attempts+1 ELSE 1 END,window_start=excluded.window_start RETURNING attempts').bind(key,start).first();return Number(row?.attempts)<=max;}
function formPage(title,description,form='',status=200,message=''){
 const body='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+esc(title)+' | Vidhan Publicity</title><style>:root{font:16px/1.5 Arial,sans-serif;color:#18324c;background:#edf3f9}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:22px}main{width:100%;max-width:475px;background:#fff;border:1px solid #d5e1ee;border-radius:20px;padding:34px;box-shadow:0 12px 50px #1a385818}img{width:52px;height:52px;border-radius:50%}.brand{display:flex;align-items:center;gap:12px;font-weight:bold;letter-spacing:.04em;font-size:14px}h1{font-size:28px;letter-spacing:-.04em;margin:25px 0 6px}p{color:#536d86;margin:0 0 18px}label{display:block;font-size:14px;font-weight:bold;margin-top:16px}input{display:block;width:100%;font:inherit;margin-top:7px;border:1px solid #b9ccde;border-radius:9px;min-height:46px;padding:11px;background:#f9fbfe}button{width:100%;margin-top:22px;background:#1c4469;color:white;padding:13px;border:0;border-radius:9px;font-size:16px;font-weight:bold;cursor:pointer}a{color:#275c89;font-weight:700;text-decoration:none}a:hover{text-decoration:underline}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #6a9fcf;outline-offset:2px}.alert{border:1px solid #ddc1a0;background:#fff4df;padding:12px;border-radius:8px;margin:15px 0;color:#805010}.links{margin-top:20px;display:flex;gap:14px;flex-wrap:wrap;font-size:14px}</style></head><body><main><div class="brand"><img src="/assets/vp-logo.png" alt=""><span>VIDHAN PUBLICITY<br>STORE ADMIN</span></div><h1>'+esc(title)+'</h1><p>'+esc(description)+'</p>'+(message?'<div class="alert" role="alert">'+esc(message)+'</div>':'')+form+'<div class="links"><a href="/">Return to website</a><a href="/admin/">Admin dashboard</a></div></main></body></html>';
 return new Response(body,{status,headers:{...common,'Content-Type':'text/html; charset=utf-8'}});
}
const field=(label,name,type='password',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" required '+extra+'></label>';
const form=(action,fields,button)=>'<form method="post" action="'+action+'">'+fields+'<button type="submit">'+button+'</button></form>';
const emailField=field('Email address','email','email','autocomplete="username" maxlength="254"');
const oldField=field('Current password','current','password','autocomplete="current-password" maxlength="256"');
const newFields=field('New password (at least 12 characters)','password','password','autocomplete="new-password" minlength="12" maxlength="256"')+field('Confirm password','confirm','password','autocomplete="new-password" minlength="12" maxlength="256"');
function loginPage(setup,status=200,message=''){return formPage('Admin sign in','Use your authorised Vidhan Publicity email and password.',form('/auth/login',emailField+field('Password','password','password','autocomplete="current-password" maxlength="256"'),'Sign in')+(setup?'<div class="links"><a href="/auth/setup">First-time owner setup</a></div>':''),status,message);}
function setupPage(status=200,message=''){return formPage('Set up owner account','Enter your one-time setup code, then choose a private password.',form('/auth/setup',emailField+field('One-time setup code','code','password','autocomplete="one-time-code" maxlength="128"')+newFields,'Create password'),status,message);}
function passwordsPage(user,status=200,message=''){const personal=form('/auth/password',oldField+newFields,'Change my password');const staff=user.owner?'<h2>Staff passwords</h2><p>First grant staff admin access in the Team access tab. Then securely set or reset their separate password here.</p>'+form('/auth/team',emailField+oldField+newFields,'Set staff password'):'';return formPage('Manage passwords','Choose a unique password for your shop. Never share your own password with staff.',personal+staff,status,message);}
async function readForm(req){if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return null;if(Number(req.headers.get('content-length')||0)>4096)return null;const body=await req.text();if(body.length>4096)return null;return new URLSearchParams(body);}
// Each server-rendered auth form carries a same-host CSRF proof. Browser
// privacy settings can omit Origin or serialize it as null on form submissions.
function validCsrf(req,c,data){
 const raw=readCookie(req,csrfName),proof=unseal(raw,c.secret),submitted=data?.get('_csrf');
 return !!(proof?.type==='csrf'&&typeof proof.nonce==='string'&&submitted&&safeEqual(raw,submitted));
}
export async function authRoute(req,DB,config=process.env){
 const response=await authRouteInternal(req,DB,config);
 const c=configuration(config);
 if(!c||new URL(req.url).origin!==c.origin||!response.headers.get('content-type')?.includes('text/html'))return response;
 let html=await response.text();
 const headers=new Headers(response.headers);
 if(html.includes('<form method="post"')){
   let token=readCookie(req,csrfName);let proof=unseal(token,c.secret);
   if(proof?.type!=='csrf'||proof.exp<Date.now()+60000){
     token=seal({type:'csrf',nonce:randomBytes(24).toString('base64url'),exp:Date.now()+3600000},c.secret);
     headers.append('Set-Cookie',cookie(token,3600,csrfName));
   }
   html=html.replace(/<form method="post" action="[^"]+">/g,tag=>tag+'<input type="hidden" name="_csrf" value="'+esc(token)+'">');
 }
 return new Response(html,{status:response.status,headers});
}
async function authRouteInternal(req,DB,config=process.env){
 const url=new URL(req.url),path=url.pathname.replace(/\/$/,'');const c=configuration(config);
 if(!c||!DB)return formPage('Admin setup pending','Administrator sign-in is not configured yet.', '',503);
 if(url.origin!==c.origin)return formPage('Use the configured website address','Open your configured production website for administrator sign-in.','',400);
 const canSetup=()=>!!(/^[a-f0-9]{64}$/.test(c.setupHash));
 const setupAvailable=async()=>canSetup()&&!(await credential(DB,c.owner));
 if(path==='/auth/login'&&req.method==='GET')return loginPage(await setupAvailable());
 if(path==='/auth/setup'&&req.method==='GET')return await setupAvailable()?setupPage():formPage('Owner account already configured','Sign in with your existing password.', '<div class="links"><a href="/auth/login">Sign in</a></div>',403);
 if(path==='/auth/password'&&req.method==='GET'){const user=await resolveIdentity(req,DB,config);return user?passwordsPage(user):redirect('/auth/login');}
 if(path==='/auth/logout'&&req.method==='GET')return formPage('Sign out','End this administration session.',form('/auth/logout','','Sign out'));
 if(req.method!=='POST')return formPage('Page not found','Return to your website.','',404);
 // An explicit wrong Origin or cross-site Fetch Metadata is always rejected.
 // For privacy browsers omitting Origin, require the signed form proof AND its
 // same-host HttpOnly cookie, rather than weakening the actual CSRF protection.
 const origin=req.headers.get('origin'),site=req.headers.get('sec-fetch-site');
 const blocked=()=>formPage('Request blocked','Please open a fresh sign-in page and try again.','<div class="links"><a href="/auth/login">Open sign-in page</a></div>',403);
 if(['cross-site','same-site'].includes(site)||(origin&&origin!=='null'&&origin!==c.origin))return blocked();
 if(!['/auth/login','/auth/setup','/auth/password','/auth/team','/auth/logout'].includes(path))return formPage('Page not found','Return to your website.','',404);
 const data=await readForm(req);
 if(origin!==c.origin&&!validCsrf(req,c,data))return blocked();
 if(path==='/auth/logout')return redirect('/',[cookie('',0)]);
 if(!data)return formPage('Invalid request','Please try again.','',400);
 const email=norm(data.get('email')),password=data.get('password')||'',confirm=data.get('confirm')||'';
 if(!await rate(DB,'global-auth',300,100))return formPage('Try again later','Too many requests. Wait a few minutes.','',429);
 if(path==='/auth/setup'){
  if(!await rate(DB,'owner-setup',900,12))return setupPage(429,'Too many attempts. Wait 15 minutes.');
  if(!(await setupAvailable())||email!==c.owner||!safeEqual(digest(data.get('code')||''),c.setupHash))return setupPage(403,'The setup code is invalid or has already been used.');
  if(!isPassword(password)||password!==confirm)return setupPage(400,'Use at least 12 characters and matching passwords.');
  const version=newVersion();const result=await DB.prepare('INSERT INTO admin_credentials(email,password_hash,version) VALUES (?,?,?) ON CONFLICT(email) DO NOTHING').bind(email,await hashPassword(password),version).run();
  if(Number(result.meta.changes)!==1)return loginPage(false,403,'Owner setup was already completed.');
  return signIn(c,email,version);
 }
 if(path==='/auth/login'){
  const permitted=email.length<=254&&await allowed(DB,email,c);const row=permitted?await credential(DB,email):null;
  if(row&&!await rate(DB,'login:'+digest(email),900,12))return loginPage(await setupAvailable(),429,'Too many attempts. Wait 15 minutes.');
  const valid=await verifyPassword(password,row?.password_hash);if(!row||!valid)return loginPage(await setupAvailable(),401,'Incorrect email or password.');
  await DB.prepare('DELETE FROM admin_login_limits WHERE bucket=?').bind('login:'+digest(email)).run();return signIn(c,email,row.version);
 }
 const user=await resolveIdentity(req,DB,config);if(!user)return redirect('/auth/login');
 if(path==='/auth/team'&&!user.owner)return formPage('Access restricted','Only the owner can manage staff passwords.','',403);
 if(!await rate(DB,'password-change:'+digest(user.email),900,10))return passwordsPage(user,429,'Too many attempts. Wait 15 minutes.');
 const own=await credential(DB,user.email);if(!await verifyPassword(data.get('current')||'',own?.password_hash))return passwordsPage(user,401,'Your current password is incorrect.');
 if(!isPassword(password)||password!==confirm)return passwordsPage(user,400,'Use at least 12 characters and matching passwords.');
 if(path==='/auth/password'){
  const updated=await DB.prepare('UPDATE admin_credentials SET password_hash=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE email=? AND version=? RETURNING version').bind(await hashPassword(password),user.email,user.version).first();
  if(!updated)return redirect('/auth/login',[cookie('',0)]);return signIn(c,user.email,updated.version);
 }
 if(email===c.owner||!await allowed(DB,email,c))return passwordsPage(user,400,'First grant this staff email admin access in Team access.');
 await DB.prepare('INSERT INTO admin_credentials(email,password_hash,version) VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash,version=admin_credentials.version+1,updated_at=CURRENT_TIMESTAMP').bind(email,await hashPassword(password),newVersion()).run();
 return passwordsPage(user,200,'Staff password saved. Share it securely with that staff member.');
}
