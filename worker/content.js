const DEFAULT_CONTENT = {
 phone:'919928006520',whatsapp:'919928006520',email:'vidhanpublicity@gmail.com',
 address:'Dabi Lane Corner, Palace Road,\nNear Bagikhana, Sirohi,\nRajasthan – 307001',
 location:'Palace Road, near Bagikhana, Sirohi, Rajasthan',
 hours:'Monday–Saturday: 10 AM–9 PM\nSunday: Closed',
 shortHours:'Mon–Sat: 10 AM–9 PM',trustHoursTitle:'Mon–Sat',trustHoursDetail:'10 AM – 9 PM · Visit our studio',
 mapUrl:'https://www.google.com/maps/search/?api=1&query=Vidhan+Publicity+Sirohi&query_place_id=ChIJ5R5UzdzbQjkR4o197UXW3sM',
 categories:['Signage & print','Business essentials','Events & gifts','Personalised products'],featured:[],
 announcementEnabled:false,announcementText:'',announcementTarget:'shop',
 promoEnabled:false,promoTitle:'',promoText:'',promoImage:'',promoCta:'Explore products',promoTarget:'shop'
};
const CONTENT_ID=1;
async function getContent(env){
 const row=env.CATALOG_ONLY?null:await env.DB.prepare('SELECT data,version,updated_at FROM site_content WHERE id=1').first();
 if(!row)return {...DEFAULT_CONTENT,version:0,updatedAt:null};
 let data;try{data=JSON.parse(row.data)}catch{throw new HttpError(500,'Website content could not be loaded.')}
 return {...DEFAULT_CONTENT,...data,version:row.version,updatedAt:row.updated_at};
}
function digitsContact(raw,label){
 let n=String(raw||'').replace(/[\s()+-]/g,'');
 if(/^\d{10}$/.test(n))n='91'+n;
 if(!/^[1-9]\d{7,14}$/.test(n))throw new HttpError(400,'Enter a valid '+label+' number (include country code for non-Indian numbers).');
 return n;
}
function formatPhone(n){
 if(/^91\d{10}$/.test(n))return '+91 '+n.slice(2,7)+' '+n.slice(7);
 return '+'+n;
}
function shortPhone(n){return /^91\d{10}$/.test(n)?n.slice(2,7)+' '+n.slice(7):'+'+n;}
function validTarget(t){
 if(t==='shop'||t==='whatsapp'||/^product:[1-9]\d{0,8}$/.test(String(t)))return t;
 throw new HttpError(400,'Select a valid promotion link.');
}
function targetLink(target,content,ps){
 if(target==='whatsapp')return 'https://wa.me/'+content.whatsapp+'?text='+encodeURIComponent('Hello Vidhan Publicity! I would like to enquire about your current promotion.');
 if(target.startsWith('product:')){const id=Number(target.split(':')[1]);if(ps.some(p=>p.id===id&&p.state==='active'))return '/product/'+id+'/';}
 return '/product/';
}
async function checkContent(input,env){
 const current=await getContent(env),ps=await catalog(env,true);
 if(input.version!==current.version)throw new HttpError(409,'Website content changed in another tab. Refresh before saving.');
 const email=text(input.email,254,true,'Email');if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,'Enter a valid email address.');
 const mapUrl=text(input.mapUrl,600,true,'Google Maps link');let maps;try{maps=new URL(mapUrl)}catch{throw new HttpError(400,'Enter a valid Google Maps link.');}
 if(maps.protocol!=='https:'||!['www.google.com','maps.google.com','maps.app.goo.gl','google.com'].includes(maps.hostname)||maps.username||maps.password)throw new HttpError(400,'Use a Google Maps HTTPS link.');
 const cats=uniqueLines(input.categories,30,60);
 if(cats.some(x=>x.toLowerCase()==='all'))throw new HttpError(400,'“All” is reserved for the all-products filter.');
 const featured=Array.isArray(input.featured)?[...new Set(input.featured.map(Number))]:[];
 if(featured.length>6||featured.some(id=>!Number.isInteger(id)||!ps.some(p=>p.id===id&&p.state!=='deleted')))throw new HttpError(400,'Select up to six existing products.');
 const promoEnabled=input.promoEnabled===true,announcementEnabled=input.announcementEnabled===true;
 const promoTitle=text(input.promoTitle,100,promoEnabled,'Promotion title'),promoText=text(input.promoText,300),promoImage=text(input.promoImage,150),promoCta=text(input.promoCta,35,promoEnabled,'Button label')||'Explore products';
 if(promoImage){if(!localImage(promoImage))throw new HttpError(400,'Use an existing or uploaded image.');if(promoImage.startsWith('/media/')&&!await env.BUCKET.head(promoImage.slice(7)))throw new HttpError(400,'Promotion image not found. Upload again.');}
 const data={phone:digitsContact(input.phone,'phone'),whatsapp:digitsContact(input.whatsapp,'WhatsApp'),email,
 address:text(input.address,280,true,'Address'),location:text(input.location,120,true,'Short location'),hours:text(input.hours,180,true,'Opening hours'),shortHours:text(input.shortHours,80,true,'Short opening hours'),
 trustHoursTitle:text(input.trustHoursTitle,32,true,'Hours title'),trustHoursDetail:text(input.trustHoursDetail,80,true,'Hours detail'),mapUrl,categories:cats,featured,
 announcementEnabled,announcementText:text(input.announcementText,130,announcementEnabled,'Announcement text'),announcementTarget:validTarget(input.announcementTarget),
 promoEnabled,promoTitle,promoText,promoImage,promoCta,promoTarget:validTarget(input.promoTarget)};
 const result=await env.DB.prepare("INSERT INTO site_content (id,data,version,updated_at) VALUES (1,?,1,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=site_content.version+1,updated_at=CURRENT_TIMESTAMP WHERE site_content.version=?").bind(JSON.stringify(data),current.version).run();
 if(Number(result.meta?.changes||0)!==1)throw new HttpError(409,'Website content changed in another tab. Refresh before saving.');
 return getContent(env);
}
function featuredOrder(ps,config){
 if(!config.featured.length)return ps;
 const order=new Map(config.featured.map((id,i)=>[id,i]));
 return [...ps].sort((a,b)=>(order.has(a.id)?order.get(a.id):100000+a.sortOrder)-(order.has(b.id)?order.get(b.id):100000+b.sortOrder)||a.id-b.id);
}
function lines(v){return esc(v).replace(/\r?\n/g,'<br>');}
function replaceLiteral(page,old,replacement){return page.split(old).join(replacement);}
function applyContent(page,c,ps,home=false){
 let s=page;
 if(c.phone!==DEFAULT_CONTENT.phone){
  s=replaceLiteral(s,'tel:+919928006520','tel:+'+c.phone);
  s=replaceLiteral(s,'+91 99280 06520',esc(formatPhone(c.phone)));
  s=replaceLiteral(s,'99280 06520',esc(shortPhone(c.phone)));
 }
 if(c.whatsapp!==DEFAULT_CONTENT.whatsapp)s=replaceLiteral(s,'https://wa.me/919928006520','https://wa.me/'+c.whatsapp);
 if(c.email!==DEFAULT_CONTENT.email)s=replaceLiteral(s,'vidhanpublicity@gmail.com',esc(c.email));
 if(c.location!==DEFAULT_CONTENT.location)s=replaceLiteral(s,esc(DEFAULT_CONTENT.location),esc(c.location));
 if(c.shortHours!==DEFAULT_CONTENT.shortHours)s=replaceLiteral(s,esc(DEFAULT_CONTENT.shortHours),esc(c.shortHours));
 if(home){
   if(c.address!==DEFAULT_CONTENT.address)s=s.replace(/(<dt>Address<\/dt><dd>)[\s\S]*?<\/dd>/,(_,a)=>a+lines(c.address)+'</dd>');
   if(c.hours!==DEFAULT_CONTENT.hours)s=s.replace(/(<dt>Opening hours<\/dt><dd>)[\s\S]*?<\/dd>/,(_,a)=>a+lines(c.hours)+'</dd>');
   if(c.trustHoursTitle!==DEFAULT_CONTENT.trustHoursTitle||c.trustHoursDetail!==DEFAULT_CONTENT.trustHoursDetail)s=s.replace('<strong>Mon–Sat</strong><span>10 AM – 9 PM · Visit our studio</span>','<strong>'+esc(c.trustHoursTitle)+'</strong><span>'+esc(c.trustHoursDetail)+'</span>');
   if(c.mapUrl!==DEFAULT_CONTENT.mapUrl)s=replaceLiteral(s,esc(DEFAULT_CONTENT.mapUrl),esc(c.mapUrl));
 }
 if(c.announcementEnabled&&c.announcementText){
  const link=targetLink(c.announcementTarget,c,ps);
  s=s.replace('<header class="header">','<a class="cms-announcement" data-promo-click="announcement" href="'+esc(link)+'"'+(link.startsWith('https:')?' target="_blank" rel="noopener noreferrer"':'')+'>'+esc(c.announcementText)+'</a><header class="header">');
 }
 if(home&&c.promoEnabled&&c.promoTitle){
  const link=targetLink(c.promoTarget,c,ps);
  const block='<section class="cms-promotion" aria-label="Current promotion"><div class="wrap cms-promo-inner'+(c.promoImage?' has-image':'')+'"><div><small>FEATURED AT VIDHAN PUBLICITY</small><h2>'+esc(c.promoTitle)+'</h2>'+(c.promoText?'<p>'+esc(c.promoText)+'</p>':'')+'<a class="btn" data-promo-click="banner" href="'+esc(link)+'"'+(link.startsWith('https:')?' target="_blank" rel="noopener noreferrer"':'')+'>'+esc(c.promoCta)+'</a></div>'+(c.promoImage?'<img src="'+esc(c.promoImage)+'" alt="'+esc(c.promoTitle)+'" loading="lazy">':'')+'</div></section>';
  s=s.replace('<section id="services">',block+'<section id="services">');
 }
 return s.replace('</body>','<script src="/assets/analytics.js" defer></script></body>');
}
const EVENT_TYPES=new Set(['visit','home_view','shop_view','product_view','bag_view','whatsapp_click','bag_checkout','bag_product_click','call_click','promo_click','add_to_bag']);
const PRODUCT_EVENTS=new Set(['product_view','whatsapp_click','bag_product_click','add_to_bag']);
function istDay(offset=0){return new Date(Date.now()+19800000-offset*86400000).toISOString().slice(0,10);}
async function recordAnalytics(req,env){
 if(req.method!=='POST')throw new HttpError(405,'Method not allowed.');
 mutationOrigin(req);
 if(env.CATALOG_ONLY)return jres({ok:true,recorded:false});
 if(await adminIdentity(req,env))return jres({ok:true,recorded:false});
 if(req.headers.get('Sec-GPC')==='1'||req.headers.get('DNT')==='1')return jres({ok:true,recorded:false});
 const input=await readJSON(req),type=input.type,id=Number(input.productId||0);
 if(!EVENT_TYPES.has(type)||!Number.isInteger(id)||id<0)throw new HttpError(400,'Invalid event.');
 if((type==='product_view'||type==='bag_product_click'||type==='add_to_bag')&&id===0)throw new HttpError(400,'Product is required.');
 if(id&&(!PRODUCT_EVENTS.has(type)||!(await catalog(env)).some(p=>p.id===id)))throw new HttpError(400,'Invalid product.');
 await env.DB.prepare('INSERT INTO analytics_daily(day,event_type,product_id,count) VALUES (?,?,?,1) ON CONFLICT(day,event_type,product_id) DO UPDATE SET count=count+1').bind(istDay(),type,id).run();
 return jres({ok:true,recorded:true});
}
async function analyticsReport(env,days){
 const rows=(await env.DB.prepare('SELECT day,event_type,product_id,count FROM analytics_daily WHERE day>=? AND day<=? ORDER BY day').bind(istDay(days-1),istDay()).all()).results||[];
 const products=await catalog(env,true);
 const totals={};const byDay=Array.from({length:days},(_,i)=>({day:istDay(days-1-i),visits:0,views:0,whatsapp:0,productViews:0}));
 const lookup=new Map(byDay.map(x=>[x.day,x]));const productStats=new Map;
 const viewTypes=new Set(['home_view','shop_view','product_view','bag_view']);
 for(const row of rows){
  const n=Number(row.count)||0,type=row.event_type;totals[type]=(totals[type]||0)+n;
  const d=lookup.get(row.day);if(d){if(type==='visit')d.visits+=n;if(viewTypes.has(type))d.views+=n;if(type==='product_view')d.productViews+=n;if(type==='whatsapp_click'||type==='bag_checkout')d.whatsapp+=n;}
  if(row.product_id){if(!productStats.has(row.product_id))productStats.set(row.product_id,{id:row.product_id,name:products.find(p=>p.id===row.product_id)?.name||'Product #'+row.product_id,views:0,enquiries:0,bagRequests:0,added:0});
   const item=productStats.get(row.product_id);if(type==='product_view')item.views+=n;if(type==='whatsapp_click')item.enquiries+=n;if(type==='bag_product_click')item.bagRequests+=n;if(type==='add_to_bag')item.added+=n;}
 }
 const leaderboard=[...productStats.values()].sort((a,b)=>b.views-a.views||b.enquiries-a.enquiries||b.bagRequests-a.bagRequests||a.id-b.id);
 return {days,start:istDay(days-1),end:istDay(),totals,series:byDay,products:leaderboard};
}
