import express from 'express';
import {Readable} from 'node:stream';
import worker from '../dist/server/index.js';
import {database,getDatabase,bucket} from './storage.js';
import {identity,authRoute} from './auth.js';
let env;
function getEnv(){return env??={DB:database(getDatabase()),BUCKET:bucket(),AUTH:identity};}
export function createApp({environment=getEnv,authenticate=authRoute}={}){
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
  const result=target.pathname.startsWith('/auth/')?await authenticate(request):await worker.fetch(request,environment(),{});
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
