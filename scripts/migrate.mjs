import {readFileSync,readdirSync} from 'node:fs';
import {getDatabase} from '../src/storage.js';
const db=getDatabase();
try{for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort()){await db.execute(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));console.log('Applied',file);}}finally{db.close();}
