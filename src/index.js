import express from 'express';
import {Readable} from 'node:stream';
import worker from '../dist/server/index.js';
import {database,getDatabase,bucket} from './storage.js';
import {resolveIdentity,authRoute} from './auth.js';
let env;
// Vercel can serve the bundled customer catalogue before durable services are configured.
 // This is never a mock admin or a writable local database.
export function createEnvironment(config=process.env){
 if(!config.TURSO_DATABASE_URL?.trim()||!config.TURSO_AUTH_TOKEN?.trim()){
   return {CATALOG_ONLY:true,AUTH:()=>null};
 }
 const DB=database(getDatabase(config));return {DB,BUCKET:bucket(),AUTH:()=>null,RESOLVE_AUTH:req=>resolveIdentity(req,DB,config)};
}
function getEnv(){return env??=createEnvironment();}
export function createApp({environment=getEnv,authenticate=(req,runtime)=>authRoute(req,runtime.DB)}={}){
 const app=express();
app.disable('x-powered-by');
app.use(async(req,res)=>{
 try{
  const host=req.get('host');if(!host)return res.status(400).send('Missing host');
  const origin='https://'+host;
  const headers=new Headers();for(const [name,value] of Object.entries(req.headers)){if(Array.isArray(value))for(const v of value)headers.append(name,v);else if(value!==undefined)headers.set(name,value);}
  // Platform impersonation headers are NEVER trusted by this host.
  headers.delete('oai-authenticated-user-email');headers.delete('oai-authenticated-user-id');headers.delete('test-email');
  const target=new URL(req.originalUrl,origin);if(target.origin!==origin)return res.status(400).send('Invalid request URL');
  const init={method:req.method,headers};if(!['GET','HEAD'].includes(req.method)){init.body=Readable.toWeb(req);init.duplex='half';}
  const request=new Request(target,init);
  const runtime=environment();
  const user=runtime.RESOLVE_AUTH&&!target.pathname.startsWith('/auth/')?await runtime.RESOLVE_AUTH(request):null;
  const wrapped=runtime.RESOLVE_AUTH?{...runtime,AUTH:()=>user}:runtime;
  const result=target.pathname.startsWith('/auth/')?
   (runtime.CATALOG_ONLY?new Response('Administrator sign-in will be available after the database is configured. The customer catalogue is available.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}}):await authenticate(request,runtime)):
   await worker.fetch(request,wrapped,{});
  res.status(result.status);for(const [k,v] of result.headers){if(k!=='set-cookie')res.setHeader(k,v);}
  const cookies=result.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
  if(!result.body||req.method==='HEAD')res.end();else Readable.fromWeb(result.body).pipe(res);
 }catch(e){console.error('Website request failed:',e.name);if(!res.headersSent)res.status(503).send('Website setup incomplete or service temporarily unavailable.');else res.end();}
});
return app;
}
const app=createApp();
export default app;
if(process.env.PORT&&!process.env.VERCEL)app.listen(Number(process.env.PORT));
