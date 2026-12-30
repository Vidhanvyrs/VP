import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from '../dist/server/index.js';
const sql=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').sort())sql.exec(readFileSync('drizzle/'+f,'utf8'));
const DB={prepare(q){const stmt=sql.prepare(q);let args=[];return {bind(...a){args=a;return this},async all(){return {results:stmt.all(...args)}},async first(){return stmt.get(...args)||null},async run(){const r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}}}}};
const objects=new Map;
const BUCKET={async put(k,b,o){objects.set(k,{bytes:new Uint8Array(b),meta:o.httpMetadata});},async head(k){const x=objects.get(k);return x&&{writeHttpMetadata(h){h.set('content-type',x.meta.contentType)},httpEtag:'"test"'}},async get(k){const x=objects.get(k);return x&&{body:x.bytes,writeHttpMetadata(h){h.set('content-type',x.meta.contentType)},httpEtag:'"test"'}}};
const env={DB,BUCKET,AUTH:req=>{const email=req.headers.get('test-email');return email?{id:'test-'+email,email,owner:email==='owner@example.com'}:null;}},origin='https://shop.example.com';
const owner='owner@example.com',staff='staff@example.com',customer='customer@example.com';
async function call(path,{method='GET',user=null,body,otherOrigin=null}={}){
 const h=new Headers();if(user){h.set('test-email',user);}
 if(method!=='GET'){h.set('origin',otherOrigin||origin);h.set('sec-fetch-site',otherOrigin?'cross-site':'same-origin');}
 if(body&&!(body instanceof FormData)){h.set('content-type','application/json');body=JSON.stringify(body)}
 return worker.fetch(new Request(origin+path,{method,headers:h,body}),env,{});
}
const bootstrap=async user=>{const r=await call('/api/admin/bootstrap',{user});assert.equal(r.status,200);return r.json()};
let home=await (await call('/')).text();assert.equal((home.match(/class="product-card"/g)||[]).length,18);assert(home.includes('Make your<br>ideas <em>stand out.</em>'));assert(!home.includes('class="nav-admin"'));
let ownerHome=await (await call('/',{user:owner})).text();assert(ownerHome.includes('class="nav-admin"'));
let initial=await bootstrap(owner);assert.equal(initial.products.length,18);assert.equal((await call('/admin/',{user:owner})).status,200);assert.equal((await call('/api/admin/bootstrap',{user:customer})).status,403);assert.equal((await call('/admin/')).status,403);
// Require versioned admin assets so newer HTML cannot load older cached styles or scripts.
const adminPage=await (await call('/admin/',{user:owner})).text();
for(const [stem,extension] of [['admin','css'],['admin','js'],['admin-cms','js']]){
 const match=adminPage.match(new RegExp('/assets/'+stem+'[.][a-f0-9]{12}[.]'+extension));
 assert(match,'Version-matched admin asset missing: '+stem+'.'+extension);
 const asset=await call(match[0]);assert.equal(asset.status,200);
 assert.equal(await asset.text(),readFileSync('web/assets/'+stem+'.'+extension,'utf8'));
}
assert.equal((await call('/api/admin/products',{method:'POST',user:customer,body:{}})).status,403);
assert.equal((await call('/api/admin/products',{method:'POST',user:owner,body:{},otherOrigin:'https://evil.example'})).status,403);
assert.equal((await call('/product/18')).status,200);
let shop=await (await call('/product/')).text();assert.equal((shop.match(/class="shop-card"/g)||[]).length,18);
// Both catalogue grids use the selected Immersive Tiles CSS, not stale cached
// styling, and every product retains its native product and WhatsApp links.
for(const page of [home,shop]){
 const match=page.match(/\/assets\/store[.][a-f0-9]{12}[.]css/);
 assert(match,'Version-matched catalogue stylesheet missing');
 const stylesheet=await call(match[0]);assert.equal(stylesheet.status,200);
 const css=await stylesheet.text();assert.equal(css,readFileSync('web/assets/store.css','utf8'));assert(css.includes('Immersive catalogue tiles'));
 for(let id=1;id<=18;id++)assert(page.includes('href="/product/'+id+'/"'));
 assert((page.match(/href="https:\/\/wa[.]me\/919928006520[?]/g)||[]).length>=18);
}

const form=new FormData();form.append('image',new Blob([readFileSync('web/assets/vp-logo.png')],{type:'image/png'}),'photo.png');
const uploaded=await call('/api/admin/upload',{method:'POST',user:owner,body:form});assert.equal(uploaded.status,201);const media=(await uploaded.json()).url;
assert.equal((await call(media)).status,404);assert.equal((await call(media,{user:owner})).status,200);
const input={name:'Test artwork <safe>',kind:'Design sample',category:'Sample test category',description:'A custom product and design',uses:['Gifts'],optionLabel:'Finish',options:['Matte'],sizeLabel:'Size',images:[{url:media,width:128,height:128,caption:'Uploaded sample'}],sortOrder:1,state:'hidden'};
let response=await call('/api/admin/products',{method:'POST',user:owner,body:input});
assert.equal(response.status,201);let created=(await response.json()).product;assert.equal(created.id,19);assert.equal((await call('/product/19/')).status,404);
assert.equal((await call(media)).status,404);
response=await call('/api/admin/products/19',{method:'PATCH',user:owner,body:{state:'active',version:created.version}});assert.equal(response.status,200);created=(await response.json()).product;
assert.equal((await call(media)).status,200);let detail=await (await call('/product/19')).text();assert(detail.includes('Test artwork &lt;safe&gt;'));assert(detail.includes(media));assert(detail.includes('id="direct-wa"'));
shop=await (await call('/product/')).text();assert.equal((shop.match(/class="shop-card"/g)||[]).length,19);assert(shop.includes('Sample test category'));
home=await (await call('/')).text();assert.equal((home.match(/class="product-card"/g)||[]).length,19);assert(home.includes('Shop all 19 products'));assert(home.includes('Sample test category'));
let liveJS=await (await call('/assets/catalog-data.js')).text();let json=JSON.parse(liveJS.split('window.VP_PRODUCTS = ')[1].split('; window.VP_STORE_CONFIG')[0]);assert.equal(json.length,19);assert.equal(json[0].id,19);
response=await call('/api/admin/products/19',{method:'PUT',user:owner,body:{...input,name:'Edited product',state:'active',version:created.version}});assert.equal(response.status,200);created=(await response.json()).product;
assert((await (await call('/product/19')).text()).includes('Edited product'));
assert.equal((await call('/api/admin/products/19',{method:'PUT',user:owner,body:{...input,version:0}})).status,409);
let r=await call('/api/admin/staff',{method:'POST',user:owner,body:{action:'add',email:staff}});assert.equal(r.status,200);assert.equal((await bootstrap(staff)).user.owner,false);assert.equal((await call('/api/admin/staff',{method:'POST',user:staff,body:{action:'add',email:customer}})).status,403);
assert.equal((await call('/admin/',{user:staff})).status,200);
response=await call('/api/admin/products/19',{method:'PATCH',user:staff,body:{state:'deleted',version:created.version}});assert.equal(response.status,200);created=(await response.json()).product;
assert.equal((await call('/product/19')).status,404);assert.equal((await call(media)).status,404);
response=await call('/api/admin/products/19',{method:'PATCH',user:owner,body:{state:'hidden',version:created.version}});assert.equal(response.status,200);created=(await response.json()).product;assert.equal(created.state,'hidden');
let first=initial.products[0];response=await call('/api/admin/products/'+first.id,{method:'PATCH',user:owner,body:{state:'hidden',version:first.version}});assert.equal(response.status,200);assert.equal((await call('/product/'+first.id+'/')).status,404);let changes=await bootstrap(owner);assert.equal(changes.products.length,19);assert.equal(changes.products.find(p=>p.id===first.id).state,'hidden');assert(changes.log.length>=6);
assert.equal((await call('/api/admin/staff',{method:'POST',user:owner,body:{action:'remove',email:staff}})).status,200);assert.equal((await call('/api/admin/bootstrap',{user:staff})).status,403);
console.log('PASS - 18 original products, hero preservation, dynamic catalogue, create/edit/hide/trash/restore, image upload and hidden access, role grants/removal, unauthorised and cross-site denial, stale version protection.');

// Content and analytics extension, using the same isolated local database.
let b=await bootstrap(owner),defaults=b.content;
assert.equal(defaults.version,0);assert.equal(defaults.promoEnabled,false);
let untouched=await (await call('/',{user:owner})).text();assert(!untouched.includes('cms-promotion')&&!untouched.includes('cms-announcement'));
const edited={...defaults,phone:'9876543210',whatsapp:'9812345678',email:'shop@example.com',location:'Test street, Sirohi',hours:'Mon–Sat: 9 AM–8 PM',shortHours:'Mon–Sat: 9 AM–8 PM',trustHoursTitle:'Daily',trustHoursDetail:'9 AM – 8 PM',address:'New test address\nSirohi',categories:['Events & gifts','Signage & print','Business essentials','Personalised products','New category'],featured:[9,3],announcementEnabled:true,announcementText:'Festive print test',announcementTarget:'shop',promoEnabled:true,promoTitle:'Try our custom gifts',promoText:'Promotional test copy',promoImage:media,promoCta:'Shop gifts',promoTarget:'product:9'};
assert.equal((await call('/api/admin/content',{method:'PUT',user:customer,body:edited})).status,403);
assert.equal((await call('/api/admin/content',{method:'PUT',user:owner,body:edited})).status,200);
let current=(await bootstrap(owner)).content;assert.equal(current.version,1);
assert.equal((await call('/api/admin/content',{method:'PUT',user:owner,body:edited})).status,409);
home=await(await call('/')).text();assert(home.includes('cms-announcement')&&home.includes('Festive print test')&&home.includes('Try our custom gifts')&&home.includes('Make your<br>ideas <em>stand out.</em>'));
assert(home.includes('New test address<br>Sirohi')&&home.includes('Daily</strong><span>9 AM – 8 PM')&&home.includes('tel:+919876543210'));
assert.equal((await call(media)).status,200); // promoted upload is visible even if product is hidden
shop=await(await call('/product/')).text();assert(shop.indexOf('View Mugs &amp; bottles')<shop.indexOf('View Custom stickers'));
assert(shop.includes('https://wa.me/919812345678'));assert(shop.includes('New category'));
let cfg=await(await call('/assets/catalog-data.js')).text();assert(cfg.includes('window.VP_STORE_CONFIG = {"whatsapp":"919812345678"}'));
assert.equal((await call('/api/admin/content',{method:'PUT',user:owner,body:{...current,promoEnabled:false,announcementEnabled:false}})).status,200);
home=await(await call('/')).text();assert(!home.includes('cms-promotion')&&!home.includes('cms-announcement'));assert.equal((await call(media)).status,404);
let noData=await(await call('/api/admin/analytics?days=7',{user:owner})).json();assert.equal(noData.series.length,7);assert.equal(noData.products.length,0);
assert.equal((await call('/api/admin/analytics?days=7',{user:customer})).status,403);
const adminEvent=await(await call('/api/analytics/event',{method:'POST',user:owner,body:{type:'product_view',productId:9}})).json();assert.equal(adminEvent.recorded,false);
for(const entry of [{type:'visit'},{type:'shop_view'},{type:'product_view',productId:9},{type:'whatsapp_click',productId:9},{type:'bag_checkout'},{type:'bag_product_click',productId:9}]){
  const rr=await call('/api/analytics/event',{method:'POST',user:customer,body:entry});assert.equal(rr.status,200);assert.equal((await rr.json()).recorded,true);
}
assert.equal((await call('/api/analytics/event',{method:'POST',user:customer,body:{type:'product_view',productId:999}})).status,400);
assert.equal((await call('/api/analytics/event',{method:'POST',user:customer,body:{type:'visit'},otherOrigin:'https://evil.example'})).status,403);
let analytics=await(await call('/api/admin/analytics?days=30',{user:owner})).json();assert.equal(analytics.totals.visit,1);assert.equal(analytics.totals.product_view,1);assert.equal(analytics.products[0].name,'Mugs & bottles');assert.equal(analytics.products[0].enquiries,1);assert.equal(analytics.products[0].bagRequests,1);assert.equal(analytics.series.length,30);assert.equal(analytics.series.at(-1).whatsapp,2);
console.log('PASS - content default and enabled/disabled promotions, featured product order, dynamic contact details, category menu, owner permissions and version conflict; zero-state analytics, admin exclusion, validated events and aggregate totals.');
