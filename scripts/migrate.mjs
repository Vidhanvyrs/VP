import {readFileSync,readdirSync} from 'node:fs';
import {getDatabase} from '../src/storage.js';
const optional=process.argv.includes('--if-configured');
const url=process.env.TURSO_DATABASE_URL?.trim();
const token=process.env.TURSO_AUTH_TOKEN?.trim();
if(optional&&!url&&!token){
 console.log('No Turso credentials configured. Building catalogue-only storefront.');
}else{
 if(!url||!token)throw new Error('Both Turso database credentials are required before migration.');
 const db=getDatabase();
 try{
  for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort()){
   await db.execute(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
   console.log('Applied',file);
  }
 }finally{db.close();}
}
