import {createClient} from '@libsql/client/web';
import {put,head,get,BlobNotFoundError} from '@vercel/blob';
export function database(client){
 return {prepare(sql){let args=[];const execute=()=>client.execute({sql,args});return {bind(...params){args=params;return this},async all(){return {results:(await execute()).rows}},async first(){return (await execute()).rows[0]||null},async run(){return {meta:{changes:(await execute()).rowsAffected}}}}}};
}
export function getDatabase(config=process.env){
 if(!config.TURSO_DATABASE_URL||!config.TURSO_AUTH_TOKEN)throw Error('Configure the Turso database credentials.');
 return createClient({url:config.TURSO_DATABASE_URL,authToken:config.TURSO_AUTH_TOKEN});
}
// Use private Blob storage. The storefront worker performs access checks before serving media.
export function bucket(api={put,head,get}){
 const path=key=>'vidhan-products/'+key;
 return {
 async put(key,bytes,{httpMetadata}){await api.put(path(key),bytes,{access:'private',addRandomSuffix:false,contentType:httpMetadata.contentType});},
 async head(key){try{const meta=await api.head(path(key));return {writeHttpMetadata(h){h.set('content-type',meta.contentType)},httpEtag:'"'+key+'"'};}catch(e){if(e instanceof BlobNotFoundError||e.name==='BlobNotFoundError')return null;throw e;}},
 async get(key){try{const result=await api.get(path(key),{access:'private',useCache:false});if(!result||!result.stream)return null;return {body:result.stream,writeHttpMetadata(h){h.set('content-type',result.blob.contentType)},httpEtag:'"'+key+'"'};}catch(e){if(e instanceof BlobNotFoundError||e.name==='BlobNotFoundError')return null;throw e;}}
 };
}
