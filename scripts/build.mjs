import {readFileSync,writeFileSync,readdirSync,mkdirSync,rmSync} from 'node:fs';
import {resolve,relative,extname} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'..'),web=resolve(root,'web'),dist=resolve(root,'dist');
const read=p=>readFileSync(p,'utf8');
const base=JSON.parse(read(resolve(web,'assets/catalog-data.js')).split('=',2).slice(1).join('=').trim().replace(/;$/,''));
for(const p of base){p.images=[{url:p.image,width:p.width,height:p.height,caption:'Original catalogue example'},{url:p.example,width:508,height:508,caption:'Illustrative product mockup'}];p.sortOrder=p.id*10;p.state='active';p.version=0;p.updatedAt=null;}
const mimes={'.webp':'image/webp','.png':'image/png','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg'};
const assets={};
function walk(dir){for(const f of readdirSync(dir,{withFileTypes:true})){const full=resolve(dir,f.name);if(f.isDirectory())walk(full);else if(f.name!=='catalog-data.js')assets['/'+relative(web,full)]=[mimes[extname(f.name)]||'application/octet-stream',readFileSync(full).toString('base64')];}}
walk(resolve(web,'assets'));
const paths={home:'index.html',catalog:'product/index.html',cart:'cart/index.html',admin:'admin/index.html',detail:'product/1/index.html'};
const pages=Object.fromEntries(Object.entries(paths).map(([k,v])=>[k,read(resolve(web,v))]));
for(const filename of ['store.css','admin.css','admin.js','admin-cms.js']){const orig='/assets/'+filename,digest=createHash('sha256').update(readFileSync(resolve(web,'assets',filename))).digest('hex').slice(0,12),versioned=orig.replace(/\.([^.]+)$/,'.'+digest+'.$1');assets[versioned]=assets[orig];for(const page of Object.keys(pages))pages[page]=pages[page].replace('"'+orig+'"','"'+versioned+'"');}
rmSync(dist,{recursive:true,force:true});mkdirSync(resolve(dist,'server'),{recursive:true});
writeFileSync(resolve(dist,'server/index.js'),'const BASE_PRODUCTS = '+JSON.stringify(base)+';\nconst ASSETS = '+JSON.stringify(assets)+';\nconst PAGES = '+JSON.stringify(pages)+';\n'+read(resolve(root,'worker/content.js'))+'\n'+read(resolve(root,'worker/index.js')));
console.log('Built store:',base.length,'products;',Object.keys(assets).length,'assets');
