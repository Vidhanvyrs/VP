import {createHmac,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
const cookieName='__Host-vp_session',flowName='__Host-vp_oauth';
const random=()=>randomBytes(32).toString('base64url');
const MAC=(data,secret)=>createHmac('sha256',secret).update(data).digest('base64url');
const safeEqual=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y);};
export function seal(data,secret){const payload=Buffer.from(JSON.stringify(data)).toString('base64url');return payload+'.'+MAC(payload,secret);}
export function unseal(value,secret){if(!value||!secret||value.length>6000)return null;const parts=value.split('.');if(parts.length!==2||!safeEqual(MAC(parts[0],secret),parts[1]))return null;try{const data=JSON.parse(Buffer.from(parts[0],'base64url').toString());return Number.isFinite(data.exp)&&data.exp>Date.now()?data:null;}catch{return null;}}
const readCookie=(req,name)=>req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const cookie=(name,value,maxAge)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+maxAge;
const response=(text,status)=>new Response(text,{status,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const redirect=(url,cookies=[])=>{const h=new Headers({'Location':url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h});};
function configuration(config){const {APP_ORIGIN,SESSION_SECRET,GOOGLE_CLIENT_ID,GOOGLE_CLIENT_SECRET,ADMIN_OWNER_EMAIL}=config;let origin;try{const u=new URL(APP_ORIGIN);if(u.protocol==='https:'&&u.origin===APP_ORIGIN)origin=u.origin;}catch{}if(!origin||!SESSION_SECRET||Buffer.byteLength(SESSION_SECRET)<32||!GOOGLE_CLIENT_ID||!GOOGLE_CLIENT_SECRET||!ADMIN_OWNER_EMAIL)return null;return {origin,secret:SESSION_SECRET,clientId:GOOGLE_CLIENT_ID,clientSecret:GOOGLE_CLIENT_SECRET,owner:ADMIN_OWNER_EMAIL.trim().toLowerCase()};}
export function identity(req,config=process.env){const c=configuration(config);if(!c)return null;const session=unseal(readCookie(req,cookieName),c.secret);if(session?.type!=='session'||typeof session.sub!=='string'||typeof session.email!=='string')return null;return {id:session.sub,email:session.email,owner:session.email===c.owner};}
export async function authRoute(req,config=process.env){const url=new URL(req.url),c=configuration(config);if(!c)return response('Admin sign-in is not configured yet. Ask the website owner to complete setup.',503);
 if(url.origin!==c.origin)return response('Use the configured website URL for administrator sign-in.',400);
 const callback=c.origin+'/auth/callback';
 if(url.pathname==='/auth/login'&&req.method==='GET'){
  const state=random(),verifier=random(),nonce=random(),flow=seal({type:'flow',state,verifier,nonce,exp:Date.now()+600000},c.secret);
  const target=new URL('https://accounts.google.com/o/oauth2/v2/auth');target.search=new URLSearchParams({client_id:c.clientId,redirect_uri:callback,response_type:'code',scope:'openid email',state,nonce,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',prompt:'select_account'});
  return redirect(target.href,[cookie(flowName,flow,600)]);
 }
 if(url.pathname==='/auth/callback'&&req.method==='GET'){
  const flow=unseal(readCookie(req,flowName),c.secret),state=url.searchParams.get('state'),code=url.searchParams.get('code');
  if(!flow||flow.type!=='flow'||!state||!safeEqual(flow.state,state)||!code)return response('Sign-in expired or cancelled. Return to /admin/ and try again.',400);
  try{
   const token=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:c.clientId,client_secret:c.clientSecret,redirect_uri:callback,grant_type:'authorization_code',code_verifier:flow.verifier})});
   if(!token.ok)throw Error('Token rejected');const {id_token}=await token.json();
   const client=new OAuth2Client(c.clientId);const ticket=await client.verifyIdToken({idToken:id_token,audience:c.clientId});const data=ticket.getPayload();
   const email=data?.email?.trim().toLowerCase();if(!data?.sub||!data.email_verified||!email||data.nonce!==flow.nonce||(!email.endsWith('@gmail.com')&&!data.hd))throw Error('Account not verified');
   const session=seal({type:'session',sub:data.sub,email,exp:Date.now()+12*3600000},c.secret);
   return redirect(c.origin+'/admin/',[cookie(flowName,'',0),cookie(cookieName,session,43200)]);
  }catch{return response('Google could not verify this account. Use a verified Gmail or Google Workspace account and try again.',403);}
 }
 if(url.pathname==='/auth/logout'&&req.method==='POST'){
  if(req.headers.get('origin')!==c.origin)return response('Cross-site request blocked.',403);
  return redirect(c.origin+'/',[cookie(cookieName,'',0)]);
 }
 return response('Not found',404);
}
