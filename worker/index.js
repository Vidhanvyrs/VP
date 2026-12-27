const DEFAULT_CATEGORIES = ['Signage & print','Business essentials','Events & gifts','Personalised products'];
const MAX_IMAGE = 4 * 1024 * 1024;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const jres = (data, status=200) => new Response(JSON.stringify(data), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const htmlRes = (body,status=200) => new Response(body,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'}});
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
function normalEmail(email){return String(email || '').trim().toLowerCase();}
// Identity is supplied by the trusted host adapter after server-side authentication.
function identity(req,env){return env.AUTH?.(req)||null;}
async function adminIdentity(req,env){
 const user=identity(req,env);if(!user)return null;if(user.owner)return user;
 const row=await env.DB.prepare('SELECT email FROM store_admins WHERE email = ?').bind(user.email).first();
 return row?user:null;
}
async function requireAdmin(req,env){const user=await adminIdentity(req,env);if(!user)throw new HttpError(403,'Administrator access required. Sign in with an authorised account.');return user;}
function mutationOrigin(req){
 const origin=req.headers.get('Origin');const here=new URL(req.url).origin;
 if(!origin || origin!==here || ['cross-site','same-site'].includes(req.headers.get('Sec-Fetch-Site')))throw new HttpError(403,'Cross-site request blocked.');
}
async function readJSON(req){
 if(Number(req.headers.get('content-length')||0)>200000)throw new HttpError(413,'Request is too large.');
 if(!req.headers.get('content-type')?.includes('application/json'))throw new HttpError(415,'Expected JSON request.');
 let value;try{value=await req.json()}catch{throw new HttpError(400,'Invalid request.')}
 if(!value || typeof value!=='object'||Array.isArray(value))throw new HttpError(400,'Invalid request.');
 return value;
}
async function catalog(env,all=false){
 const result=env.CATALOG_ONLY?{results:[]}:await env.DB.prepare('SELECT id,data,state,version,updated_at FROM catalog_edits').all();
 const map=new Map(BASE_PRODUCTS.map(p=>[p.id,{...p}]));
 for(const row of result.results || []){
   let value;try{value=JSON.parse(row.data)}catch{continue;}
   map.set(row.id,{...value,id:row.id,state:row.state,version:row.version,updatedAt:row.updated_at});
 }
 return [...map.values()].filter(p=>all||p.state==='active').sort((a,b)=>a.sortOrder-b.sortOrder||a.id-b.id);
}
const categories=(products,content=DEFAULT_CONTENT)=>[...new Set([...content.categories,...products.filter(p=>p.state!=='deleted').map(p=>p.category)])];
function publicProduct(p){const {id,name,kind,category,description,uses,optionLabel,options,sizeLabel,images,sortOrder}=p; const cover=images[0];return {id,name,kind,category,description,uses,optionLabel,options,sizeLabel,images,sortOrder,image:cover.url,width:cover.width,height:cover.height,example:images[1]?.url||cover.url};}
function text(value,max,required=false,name='Field'){
 if(typeof value!=='string')value='';
 value=value.trim();if(required&&!value)throw new HttpError(400,name+' is required.');if(value.length>max)throw new HttpError(400,name+' is too long (max '+max+' characters).');return value;
}
function uniqueLines(arr,max,maxLen){
 if(!Array.isArray(arr))return [];
 const out=[];for(const x of arr){const value=text(x,maxLen);if(value&&!out.includes(value))out.push(value);}
 if(out.length>max)throw new HttpError(400,'Too many options. Maximum '+max+'.');return out;
}
function localImage(url){return typeof url==='string' && ((/^\/assets\/[a-zA-Z0-9_./-]+$/.test(url) && url in ASSETS && ASSETS[url][0].startsWith('image/')) || /^\/media\/[0-9a-f-]{36}\.(?:webp|png|jpg)$/.test(url));}
async function validProduct(input, env){
 const name=text(input.name,90,true,'Product name'), category=text(input.category,60,true,'Category'), kind=text(input.kind,70,true,'Short product type'), description=text(input.description,800,true,'Description');
 if(category.toLowerCase()==='all')throw new HttpError(400,'“All” is reserved for the product filter.');
 const optionLabel=text(input.optionLabel,70,false,'Option label')||'Product type';
 const list=uniqueLines(input.options,18,80).filter(x=>x!=='Not sure — advise me');
 const options=['Not sure — advise me',...list];const sizeLabel=text(input.sizeLabel,90,false,'Size label')||'Size / custom requirements';
 const uses=uniqueLines(input.uses,8,75);
 const sortOrder=Math.max(0,Math.min(999999,Number.isFinite(Number(input.sortOrder))?Math.floor(Number(input.sortOrder)):1000));
 if(!Array.isArray(input.images)||input.images.length<1||input.images.length>8)throw new HttpError(400,'Add between 1 and 8 product images.');
 const images=[];
 for(const x of input.images){
   if(!x||!localImage(x.url))throw new HttpError(400,'Use an existing or uploaded image, not an external link.');
   if(images.some(p=>p.url===x.url))continue;
   if(x.url.startsWith('/media/')){
     const r=await env.BUCKET.head(x.url.slice('/media/'.length));if(!r)throw new HttpError(400,'An uploaded image could not be found. Upload it again.');
   }
   const dim=v=>Math.max(1,Math.min(16000,Math.round(Number(v)||600)));
   images.push({url:x.url,width:dim(x.width),height:dim(x.height),caption:text(x.caption,100)||'Product example'});
 }
 if(!images.length)throw new HttpError(400,'Add at least one product image.');
 const state=input.state==='hidden'?'hidden':'active';
 return {data:{name,category,kind,description,optionLabel,options,sizeLabel,uses,images,sortOrder},state};
}
async function audit(env,user,action,id,detail){
 try{await env.DB.prepare('INSERT INTO admin_log (actor,action,product_id,detail) VALUES (?,?,?,?)').bind(user.email,action,id||null,detail||'').run();}catch(e){console.error('Audit write failed');}
}
function relevantID(path){
 const match=path.match(/^\/api\/admin\/products\/(\d+)$/);return match?Number(match[1]):null;
}
function expectVersion(input,current){if(!Number.isInteger(input.version)||input.version!==current.version)throw new HttpError(409,'This product was changed in another tab. Reload and try again.');}
async function writeProduct(env,current,data,state){
 const r=await env.DB.prepare("INSERT INTO catalog_edits (id,data,state,version,updated_at) VALUES (?,?,?,1,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET data=excluded.data,state=excluded.state,version=catalog_edits.version+1,updated_at=CURRENT_TIMESTAMP WHERE catalog_edits.version=?").bind(current.id,JSON.stringify(data),state,current.version).run();
 if(Number(r.meta?.changes||0)!==1)throw new HttpError(409,'This product was changed in another tab. Reload and try again.');
}
function cleanStored(p){const {name,category,kind,description,optionLabel,options,sizeLabel,uses,images,sortOrder}=p;return {name,category,kind,description,optionLabel,options,sizeLabel,uses,images,sortOrder};}
function fileKind(b){if(b.length>=12 && b[0]===0x89 && b[1]===0x50&&b[2]===0x4e&&b[3]===0x47&&b[4]===0x0d&&b[5]===0x0a&&b[6]===0x1a&&b[7]===0x0a)return ['png','image/png'];if(b.length>=3&&b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return ['jpg','image/jpeg'];if(b.length>=12&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return ['webp','image/webp'];return null;}
async function handleAdmin(req,env,path){
 const user=await requireAdmin(req,env);const method=req.method;
 if(!['GET','HEAD'].includes(method))mutationOrigin(req);
 if(path==='/api/admin/bootstrap' && method==='GET'){
   const ps=await catalog(env,true);
   const staff=user.owner?(await env.DB.prepare('SELECT email,created_at FROM store_admins ORDER BY email').all()).results:[];
   const log=(await env.DB.prepare('SELECT action,product_id,detail,actor,created_at FROM admin_log ORDER BY id DESC LIMIT 15').all()).results;
   const content=await getContent(env);return jres({user:{email:user.email,owner:user.owner},products:ps,categories:categories(ps,content),staff,log,content});
 }
 if(path==='/api/admin/content'&&method==='PUT'){const content=await checkContent(await readJSON(req),env);await audit(env,user,'Updated website content',null,'Promotions, contact information and featured products');return jres({content});}
 if(path==='/api/admin/analytics'&&method==='GET'){const requested=Number(new URL(req.url).searchParams.get('days')||30);return jres(await analyticsReport(env,[7,30,90].includes(requested)?requested:30));}
 if(path==='/api/admin/products'&&method==='POST'){
   const {data,state}=await validProduct(await readJSON(req),env);
   const row=await env.DB.prepare("INSERT INTO catalog_edits (id,data,state,version,updated_at) SELECT MAX(18,COALESCE(MAX(id),0))+1,?,?,1,CURRENT_TIMESTAMP FROM catalog_edits RETURNING id,version,updated_at").bind(JSON.stringify(data),state).first();
   if(!row)throw new HttpError(500,'Could not create product. Try again.');
   await audit(env,user,'Created product',row.id,data.name);
   return jres({product:{...data,id:row.id,state,version:row.version,updatedAt:row.updated_at}},201);
 }
 const id=relevantID(path);
 if(id!==null&&['PUT','PATCH'].includes(method)){
   const input=await readJSON(req),current=(await catalog(env,true)).find(x=>x.id===id);
   if(!current)throw new HttpError(404,'Product not found.');
   expectVersion(input,current);
   if(method==='PATCH'){
     if(!['active','hidden','deleted'].includes(input.state))throw new HttpError(400,'Invalid product status.');
     await writeProduct(env,current,cleanStored(current),input.state);
     await audit(env,user,input.state==='deleted'?'Moved to trash':input.state==='active'?'Published product':'Hidden product',id,current.name);
   }else{
     if(current.state==='deleted')throw new HttpError(409,'Restore this product before editing.');
     const {data,state}=await validProduct(input,env);await writeProduct(env,current,data,state);await audit(env,user,'Updated product',id,data.name);
   }
   return jres({product:(await catalog(env,true)).find(x=>x.id===id)});
 }
 if(path==='/api/admin/upload'&&method==='POST'){
   if(Number(req.headers.get('content-length')||0)>MAX_IMAGE+65536)throw new HttpError(413,'Image is larger than 4 MB.');
   if(!req.headers.get('content-type')?.includes('multipart/form-data'))throw new HttpError(415,'Expected image upload.');
   let form;try{form=await req.formData()}catch{throw new HttpError(400,'Invalid upload.')}
   const file=form.get('image');if(!file||typeof file.arrayBuffer!=='function'||file.size<1)throw new HttpError(400,'Select an image.');
   if(file.size>MAX_IMAGE)throw new HttpError(413,'Image must be under 4 MB.');
   const bytes=new Uint8Array(await file.arrayBuffer());const kind=fileKind(bytes);
   if(!kind)throw new HttpError(415,'Only PNG, JPEG and WebP image files are supported.');
   const [ext,type]=kind;if(file.type&&file.type!==type)throw new HttpError(415,'The file contents do not match the image type.');
   const key=crypto.randomUUID()+'.'+ext;
   await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:type,cacheControl:'private, max-age=86400'}});
   return jres({url:'/media/'+key},201);
 }
 if(path==='/api/admin/staff'&&method==='POST'){
   if(!user.owner)throw new HttpError(403,'Only the owner may manage administrators.');
   const input=await readJSON(req),email=normalEmail(input.email);
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new HttpError(400,'Enter a valid email address email.');
   if(email===user.email)throw new HttpError(400,'This account is already the owner.');
   if(input.action==='remove'){await env.DB.prepare('DELETE FROM store_admins WHERE email=?').bind(email).run();await env.DB.prepare('DELETE FROM admin_credentials WHERE email=?').bind(email).run();await audit(env,user,'Removed staff access',null,email);}
   else if(input.action==='add'){await env.DB.prepare('INSERT OR IGNORE INTO store_admins(email) VALUES (?)').bind(email).run();await audit(env,user,'Granted staff access',null,email);}
   else throw new HttpError(400,'Invalid staff action.');
   return jres({staff:(await env.DB.prepare('SELECT email,created_at FROM store_admins ORDER BY email').all()).results});
 }
 throw new HttpError(404,'Not found.');
}
const wa=p=>'https://wa.me/919928006520?text='+encodeURIComponent('Hello Vidhan Publicity! I would like a quote for '+p.name+'.');
function imgTag(p,extra=''){const image=p.images[0];return '<img src="'+esc(image.url)+'" alt="'+esc(p.name)+' example" loading="lazy" width="'+image.width+'" height="'+image.height+'" '+extra+'>';}
function shopCard(p){return '<article class="shop-card" data-id="'+p.id+'" data-category="'+esc(p.category)+'"><a class="card-image" href="/product/'+p.id+'/" aria-label="View '+esc(p.name)+'">'+imgTag(p)+'</a><div class="shop-card-info"><span class="product-kind">'+esc(p.kind)+'</span><h3><a href="/product/'+p.id+'/">'+esc(p.name)+'</a></h3><p class="quote-label">Custom quote</p><div class="card-actions"><a class="view-product" href="/product/'+p.id+'/">View product</a><a class="quick-wa" href="'+esc(wa(p))+'" target="_blank" rel="noopener noreferrer" aria-label="Enquire about '+esc(p.name)+' on WhatsApp">Enquire</a></div></div></article>';}
function homeCard(p){return '<article class="product-card" data-id="'+p.id+'" data-category="'+esc(p.category)+'"><a class="home-product-image" href="/product/'+p.id+'/" aria-label="View '+esc(p.name)+'">'+imgTag(p)+'</a><div class="product-info"><span class="product-kind">'+esc(p.kind)+'</span><h3><a class="home-product-title" href="/product/'+p.id+'/">'+esc(p.name)+'</a></h3><a class="home-view" href="/product/'+p.id+'/">View product</a> <a href="'+esc(wa(p))+'" target="_blank" rel="noopener noreferrer" aria-label="Enquire about '+esc(p.name)+'">Enquire</a></div></article>';}
function filterButtons(ps,shop,content){return ['All',...categories(ps,content)].map(c=>'<button type="button" class="filter'+(c==='All'?' active':'')+'" '+(shop?'data-shop-filter':'data-filter')+'="'+esc(c)+'" aria-pressed="'+(c==='All')+'">'+esc(c==='All'?'All products':c)+'</button>').join('');}
function addAdminNav(page,isAdmin){return isAdmin?page.replace(/(<a class="nav-shop"[^>]*>Shop<\/a>)/,'$1<a class="nav-admin" href="/admin/">Admin</a>'):page;}
function renderHome(ps,isAdmin,content){
 let s=PAGES.home.replace(/<div class="product-grid">[\s\S]*?<\/div>(?=<p class="smallprint">)/,'<div class="product-grid">'+ps.map(homeCard).join('')+'</div>');
 s=s.replace(/(<div class="product-filters"[^>]*>)[\s\S]*?<\/div>/,(_,open)=>open+filterButtons(ps,false,content)+'</div>');
 s=s.replace(/(<p class="product-count"[^>]*>)[\s\S]*?<\/p>/,(_,open)=>open+ps.length+' product'+(ps.length===1?'':'s')+'</p>');
 s=s.replace('Shop all 18 products','Shop all '+ps.length+' products');
 return addAdminNav(s,isAdmin);
}
function renderCatalog(ps,isAdmin,content){
 let s=PAGES.catalog.replace(/<div id="shop-grid" class="shop-grid">[\s\S]*?<\/div>(?=<div id="no-results")/,'<div id="shop-grid" class="shop-grid">'+ps.map(shopCard).join('')+'</div>');
 s=s.replace(/(<div class="product-filters">)[\s\S]*?<\/div>/,(_,open)=>open+filterButtons(ps,true,content)+'</div>');
 s=s.replace('id="shop-count" aria-live="polite">18 products','id="shop-count" aria-live="polite">'+ps.length+' products');
 return addAdminNav(s,isAdmin);
}
function renderDetail(p,ps,isAdmin){
 const img=p.images[0];
 const thumbnails=p.images.map((x,i)=>'<button class="thumb'+(i===0?' active':'')+'" data-src="'+esc(x.url)+'" data-caption="'+esc(x.caption)+'" aria-label="Show '+esc(x.caption)+' '+(i+1)+'" aria-pressed="'+(i===0)+'"><img src="'+esc(x.url)+'" alt=""></button>').join('');
 const opts=p.options.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('');
 let related=ps.filter(x=>x.category===p.category&&x.id!==p.id).slice(0,3);if(related.length<3)related.push(...ps.filter(x=>x.id!==p.id&&!related.some(y=>y.id===x.id)).slice(0,3-related.length));
 const body='<main id="main" data-product-id="'+p.id+'"><div class="wrap detail-wrap"><div class="breadcrumbs"><a href="/">Home</a><span> / </span><a href="/product/">Shop</a><span> / </span><a href="/product/?category='+encodeURIComponent(p.category)+'">'+esc(p.category)+'</a><span> / </span>'+esc(p.name)+'</div><div class="detail-layout"><div class="detail-gallery"><figure class="main-photo"><img id="main-product-image" src="'+esc(img.url)+'" alt="'+esc(p.name)+' product example"><button type="button" class="image-expand" id="expand-image" aria-label="Enlarge product photo">⤢</button></figure><div class="thumbnails">'+thumbnails+'</div><p id="image-caption" class="gallery-caption">'+esc(img.caption)+'</p><dialog id="image-dialog"><div class="zoom-top"><span id="zoom-caption">Product image</span><button id="close-image" aria-label="Close enlarged photo">✕</button></div><img id="zoom-image" alt="'+esc(p.name)+' enlarged example"></dialog></div><div class="detail-info"><span class="shop-kicker">'+esc(p.category)+'</span><h1>'+esc(p.name)+'</h1><p class="detail-description">'+esc(p.description)+'</p><div class="price-line"><strong>Price on request</strong><span>Made to order</span></div><p class="quote-explain">Every order is customised. Our team will confirm the price, material, availability and production time with you.</p><form id="product-form" data-product="'+p.id+'"><label for="product-option">'+esc(p.optionLabel)+'</label><select id="product-option">'+opts+'</select><label for="product-size">'+esc(p.sizeLabel)+' <span class="optional">(optional)</span></label><input id="product-size" placeholder="'+esc(p.sizeLabel)+'" maxlength="100"><div class="quantity-wrap"><label for="product-qty">Quantity</label><div class="quantity-control"><button type="button" data-qty="-1" aria-label="Decrease quantity">−</button><input id="product-qty" type="number" min="1" max="10000" value="1" inputmode="numeric"><button type="button" data-qty="1" aria-label="Increase quantity">+</button></div></div><label for="product-note">Extra requirements <span class="optional">(optional)</span></label><textarea id="product-note" rows="2" maxlength="400" placeholder="Artwork, colour, deadline, or other details"></textarea><div class="product-actions"><a class="btn whatsapp-btn" id="direct-wa" href="'+esc(wa(p))+'" target="_blank" rel="noopener noreferrer">Enquire on WhatsApp</a><button type="submit" class="btn light" id="add-to-bag">Add to quote bag</button></div><p id="add-feedback" aria-live="polite" class="add-feedback"></p><p class="handoff-note">No payment taken on the website. Payment, artwork approval, pickup and delivery arrangements are handled by Vidhan Publicity over WhatsApp.</p></form><div class="detail-benefits"><div><b>Custom design</b><span>Share your artwork or ask for help.</span></div><div><b>Direct support</b><span>Speak to our Sirohi office.</span></div></div></div></div>'+ (p.uses.length?'<section class="detail-extra"><h2>Ideal for</h2><ul class="use-chips">'+p.uses.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><p>Choose your options above or tell us what you have in mind. Final specifications are discussed before production.</p></section>':'')+(related.length?'<section class="related-section"><div class="related-title"><h2>You may also like</h2><a href="/product/">Shop all products</a></div><div class="related-grid">'+related.map(shopCard).join('')+'</div></section>':'')+'</div></main>';
 let page=PAGES.detail.replace(/<title>[\s\S]*?<\/title>/,'<title>'+esc(p.name)+' | Vidhan Publicity</title>').replace(/<meta name="description" content="[^"]*">/,'<meta name="description" content="'+esc(p.description)+'">').replace(/<main id="main"[^>]*>[\s\S]*?<\/main>/,()=>body);
 return addAdminNav(page,isAdmin);
}
function basicPage(title,description,signIn=false){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(title)+' | Vidhan Publicity</title><link rel="stylesheet" href="/assets/base.css"><link rel="stylesheet" href="/assets/store.css"></head><body><main class="wrap" style="padding:90px 0"><div class="empty-state"><h2>'+esc(title)+'</h2><p>'+esc(description)+'</p>'+(signIn?'<a class="btn" href="/auth/login" target="_top">Sign in to admin</a> ':'')+'<a class="btn light" href="/product/">Return to shop</a></div></main></body></html>';}
async function workerFetch(req,env){
 const url=new URL(req.url),path=url.pathname.replace(/\/$/,'')||'/';
 if(path.startsWith('/api/admin/'))return env.CATALOG_ONLY?jres({error:'Administrator setup is pending. The customer catalogue is available.'},503):handleAdmin(req,env,path);
 if(path==='/api/analytics/event')return recordAnalytics(req,env);
 if(path.startsWith('/media/')){
   if(req.method!=='GET'&&req.method!=='HEAD')throw new HttpError(405,'Method not allowed.');
   const key=path.slice(7);if(!/^[0-9a-f-]{36}\.(?:webp|png|jpg)$/.test(key))throw new HttpError(404,'Image not found.');
   const c=await getContent(env);const allowed=await adminIdentity(req,env)||(await catalog(env)).some(p=>p.images.some(x=>x.url===path))||(c.promoEnabled&&c.promoImage===path);
   if(!allowed)throw new HttpError(404,'Image not found.');
   const object=req.method==='HEAD'?await env.BUCKET.head(key):await env.BUCKET.get(key);if(!object)throw new HttpError(404,'Image not found.');
   const headers=new Headers;object.writeHttpMetadata(headers);headers.set('Cache-Control','private, max-age=86400');headers.set('X-Content-Type-Options','nosniff');headers.set('ETag',object.httpEtag);
   return new Response(req.method==='HEAD'?null:object.body,{headers});
 }
 if(path in ASSETS){
   if(req.method!=='GET'&&req.method!=='HEAD')throw new HttpError(405,'Method not allowed.');
   const [mime,data]=ASSETS[path];const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));return new Response(req.method==='HEAD'?null:bytes,{headers:{'Content-Type':mime,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
 }
 if(path==='/assets/catalog-data.js'){
   const c=await getContent(env);const products=featuredOrder(await catalog(env),c).map(publicProduct);return new Response('window.VP_PRODUCTS = '+JSON.stringify(products).replace(/</g,'\\u003c')+'; window.VP_STORE_CONFIG = '+JSON.stringify({whatsapp:c.whatsapp})+';', {headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }
 if(req.method!=='GET'&&req.method!=='HEAD')throw new HttpError(405,'Method not allowed.');
 if(path==='/admin'){
   if(env.CATALOG_ONLY)return htmlRes(basicPage('Admin setup pending','The customer catalogue is live. Product editing, media uploads and analytics will be enabled once the database and secure sign-in are configured.'),503);
   const user=await adminIdentity(req,env);if(!user)return htmlRes(identity(req,env)?basicPage('Access restricted','Only authorised Vidhan Publicity administrators can manage the catalogue.'):basicPage('Administrator sign-in','Sign in with your authorised email and password.',true),403);
   return htmlRes(PAGES.admin);
 }
 if(path==='/'||path==='/product'||path==='/cart'||/^\/product\/\d+$/.test(path)){
   const user=await adminIdentity(req,env);
   const content=await getContent(env),ps=featuredOrder(await catalog(env),content);
   if(path==='/cart')return htmlRes(applyContent(addAdminNav(PAGES.cart,!!user),content,ps));
   if(path==='/')return htmlRes(applyContent(renderHome(ps,!!user,content),content,ps,true));
   if(path==='/product')return htmlRes(applyContent(renderCatalog(ps,!!user,content),content,ps));
   const p=ps.find(x=>x.id===Number(path.split('/')[2]));
   if(!p)return htmlRes(basicPage('Product unavailable','This product is not currently in the catalogue.'),404);
   return htmlRes(applyContent(renderDetail(p,ps,!!user),content,ps));
 }
 return htmlRes(basicPage('Page not found','Browse our catalogue to find a product.'),404);
}
export default {async fetch(req,env,ctx){try{return await workerFetch(req,env);}catch(e){const status=e instanceof HttpError?e.status:500;const message=e instanceof HttpError?e.message:'The store is temporarily unavailable. Please try again.';if(status===500)console.error(e?.stack||e);return new URL(req.url).pathname.startsWith('/api/')?jres({error:message},status):htmlRes(basicPage(status===404?'Page not found':'Unable to load',message),status);}}};
