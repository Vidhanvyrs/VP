// Local-only preview adapter. The production Worker does not import or package this
// module, and never grants access on localhost or by a test header.
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
for(const f of readdirSync('drizzle').sort())db.exec(readFileSync('drizzle/'+f,'utf8'));
const DB={prepare(q){const stmt=db.prepare(q);let args=[];return {bind(...a){args=a;return this},async all(){return {results:stmt.all(...args)}},async first(){return stmt.get(...args)||null},async run(){let r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}}}}};
const objects=new Map();
const BUCKET={async put(k,b,o){objects.set(k,{bytes:new Uint8Array(b),meta:o.httpMetadata});},async head(k){const x=objects.get(k);return x&&{writeHttpMetadata(h){h.set('content-type',x.meta.contentType)},httpEtag:'"local"'}},async get(k){const x=objects.get(k);return x&&{body:x.bytes,writeHttpMetadata(h){h.set('content-type',x.meta.contentType)},httpEtag:'"local"'}}};
const portArg=process.argv.indexOf('--port'), hostArg=process.argv.indexOf('--host');
const port=Number(portArg>=0?process.argv[portArg+1]:process.env.PORT||process.env.SITES_PREVIEW_PORT||4173), host=hostArg>=0?process.argv[hostArg+1]:'127.0.0.1';
http.createServer(async (req,res)=>{
 try{
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers)){if(Array.isArray(value))for(const v of value)headers.append(key,v);else if(value!==undefined)headers.set(key,value);}

  const base='http://'+(req.headers.host||'127.0.0.1:'+port);
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const request=new Request(new URL(req.url||'/',base),{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
  const response=await worker.fetch(request,{DB,BUCKET,AUTH:()=>({id:'local-preview-owner',email:'owner@example.com',owner:true})},{});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){console.error(e);res.writeHead(500);res.end('Local preview error');}
}).listen(port,host,()=>console.log('LOCAL DEMO ONLY: mock admin, isolated data, listening on '+port));
