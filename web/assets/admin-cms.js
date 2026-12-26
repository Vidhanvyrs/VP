(() => {
'use strict';
const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],admin=window.VP_ADMIN;
if(!admin)return;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const num=n=>(Number(n)||0).toLocaleString('en-IN');
const fields={phone:'#content-phone',whatsapp:'#content-whatsapp',email:'#content-email',address:'#content-address',location:'#content-location',hours:'#content-hours',shortHours:'#content-short-hours',trustHoursTitle:'#content-trust-title',trustHoursDetail:'#content-trust-detail',mapUrl:'#content-map',announcementText:'#announcement-text',announcementTarget:'#announcement-target',promoTitle:'#promo-title',promoText:'#promo-text',promoCta:'#promo-cta',promoTarget:'#promo-target'};
let settings=null,featured=[],promoImage='',dirty=false,saving=false,uploading=false,report=null,analyticsLoaded=false,reportRequest=0;
function err(message){$('#content-error').hidden=!message;$('#content-error').textContent=message;if(message)$('#content-error').scrollIntoView({block:'nearest'});}
function status(){
 const text=uploading?'Uploading banner image…':saving?'Saving website content…':dirty?'Unsaved changes':settings?.updatedAt?'Saved changes':'Using original website defaults';
 $('#content-state').textContent=text;$('.cms-save').dataset.dirty=String(dirty);
 $('#save-content').disabled=!settings||!dirty||saving||uploading;
}
function markDirty(){dirty=true;status();}
function listProducts(){return (admin.getState().products||[]).filter(p=>p.state!=='deleted');}
function populateOptions(sel,value){
 const active=listProducts().filter(p=>p.state==='active');sel.replaceChildren(new Option('All products','#unused'),new Option('WhatsApp enquiry','whatsapp'));
 sel.options[0].value='shop';
 for(const p of active)sel.add(new Option(p.name,'product:'+p.id));
 if(value&&!Array.from(sel.options).some(x=>x.value===value))sel.add(new Option('Unavailable product (falls back to shop)',value));
 sel.value=value||'shop';
}
function populateImages(){
 const sel=$('#promo-image-select');sel.replaceChildren(new Option('No image',''));
 const seen=new Set;for(const p of listProducts()){p.images.forEach((img,i)=>{if(!seen.has(img.url)){seen.add(img.url);sel.add(new Option(p.name+' · Image '+(i+1),img.url));}})}
 if(promoImage&&!seen.has(promoImage))sel.add(new Option('Current uploaded banner',promoImage));
 sel.value=promoImage;
}
function renderFeatured(){
 const list=$('#featured-products');
 const products=listProducts().sort((a,b)=>{const ia=featured.indexOf(a.id),ib=featured.indexOf(b.id);return(ia<0?999:ia)-(ib<0?999:ib)||a.sortOrder-b.sortOrder||a.id-b.id;});
 list.innerHTML=products.map(p=>{const index=featured.indexOf(p.id),checked=index>=0;return '<label class="featured-choice"><input type="checkbox" data-feature="'+p.id+'" '+(checked?'checked':'')+' '+(!checked&&featured.length>=6?'disabled':'')+'><img src="'+esc(p.images[0]?.url||'')+'" alt="" loading="lazy"><span>'+esc(p.name)+(checked?'<b>Featured #'+(index+1)+'</b>':p.state==='hidden'?'<b>Hidden until published</b>':'')+'</span></label>';}).join('');
 $('#featured-count').textContent=featured.length+' of 6 selected';
}
function preview(){
 const announcement=$('#announcement-text').value.trim();$('#announcement-preview').textContent=announcement||'Your announcement will appear here';
 for(const [control,tag] of [['#announcement-enabled','#announcement-preview-state'],['#promo-enabled','#promo-preview-state']]){const enabled=$(control).checked;$(tag).textContent=enabled?'Enabled in editor':'Hidden in editor';$(tag).classList.toggle('enabled',enabled);}

 $('#promo-preview-title').textContent=$('#promo-title').value.trim()||'Your promotion title';$('#promo-preview-text').textContent=$('#promo-text').value||'Describe your offer or featured collection here.';
 $('#promo-preview-button').textContent=$('#promo-cta').value.trim()||'Explore products';
 const img=$('#promo-preview-img');img.hidden=!promoImage;if(promoImage)img.src=promoImage;else img.removeAttribute('src');
}
function loadSettings(force=false){
 const incoming=admin.getState().content;if(!incoming)return;
 if(dirty&&!force)return;
 settings={...incoming};featured=settings.featured.filter(id=>listProducts().some(p=>p.id===id));promoImage=settings.promoImage||'';
 populateOptions($('#announcement-target'),settings.announcementTarget);
 populateOptions($('#promo-target'),settings.promoTarget);
 for(const [k,selector] of Object.entries(fields))$(selector).value=settings[k]??'';
 $('#announcement-enabled').checked=settings.announcementEnabled;$('#promo-enabled').checked=settings.promoEnabled;
 $('#content-categories').value=settings.categories.join('\n');
 populateImages();renderFeatured();preview();dirty=false;err('');status();
}
$('#content-form').addEventListener('input',()=>{markDirty();preview()});
$('#content-form').addEventListener('change',e=>{if(e.target.id!=='promo-upload'){markDirty();preview();}});
$('#featured-products').addEventListener('change',e=>{
 const el=e.target.closest('[data-feature]');if(!el)return;const id=Number(el.dataset.feature);
 if(el.checked&&!featured.includes(id)&&featured.length<6)featured.push(id);else if(!el.checked)featured=featured.filter(x=>x!==id);
 markDirty();renderFeatured();
});
$('#promo-image-select').addEventListener('change',e=>{promoImage=e.target.value;markDirty();preview();});
$('#remove-promo-image').addEventListener('click',()=>{promoImage='';populateImages();markDirty();preview()});
$('#promo-upload').addEventListener('change',async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file||uploading||saving)return;
 uploading=true;status();$('#promo-upload-status').textContent='Uploading…';
 try{const prepared=await admin.prepareImage(file),f=new FormData();f.append('image',prepared.file);const r=await admin.api('/upload',{method:'POST',body:f});promoImage=r.url;populateImages();markDirty();preview();$('#promo-upload-status').textContent='Image uploaded. Save to publish.';}
 catch(error){err(error.message);$('#promo-upload-status').textContent='Upload failed';}
 finally{uploading=false;status();}
});
$('#reload-content').addEventListener('click',async()=>{
 if(dirty&&!await admin.confirmAction('Discard unsaved edits?','Reloading will discard changes you have not saved.','Reload',false))return;
 try{dirty=false;await admin.refresh(true);loadSettings(true);admin.notice('Saved website content loaded.');}catch(error){admin.notice(error.message,true);}
});
$('#content-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!settings||saving||uploading)return;err('');
 const body={version:settings.version,featured,promoImage,categories:$('#content-categories').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),announcementEnabled:$('#announcement-enabled').checked,promoEnabled:$('#promo-enabled').checked};
 for(const [k,selector] of Object.entries(fields))body[k]=$(selector).value;
 if(!await admin.confirmAction('Save website changes?','This updates the storefront. Disabled promotions remain hidden.','Save content',false))return;
 saving=true;status();
 try{const r=await admin.api('/content',{method:'PUT',body:JSON.stringify(body)});settings=r.content;dirty=false;await admin.refresh(true);loadSettings(true);admin.notice('Website content saved. Refresh the shop to see changes.');}
 catch(error){err(error.message);}
 finally{saving=false;status();}
});
function renderReport(r){
 const t=r.totals||{},tot=types=>types.reduce((n,k)=>n+(Number(t[k])||0),0);
 const views=tot(['home_view','shop_view','product_view','bag_view']),wa=tot(['whatsapp_click','bag_checkout']);
 const metrics=[['Browser visits',t.visit,'Sessions, not unique people'],['Page views',views,'Home, shop, product and quote bag'],['Product views',t.product_view,'Individual product pages'],['WhatsApp clicks',wa,'Direct and quote-bag handoffs']];
 $('#analytics-period').textContent=r.start+' to '+r.end+' · '+r.days+' days (IST)';
 $('#analytics-metrics').innerHTML=metrics.map(([name,value,caption])=>'<article class="analytics-metric"><span>'+esc(name)+'</span><strong>'+num(value)+'</strong><small>'+esc(caption)+'</small></article>').join('');
 const max=Math.max(1,...r.series.map(x=>Math.max(x.views,x.whatsapp)));
 $('#activity-chart').innerHTML=r.series.map(d=>'<div class="chart-col" title="'+esc(d.day)+': '+num(d.views)+' page views, '+num(d.whatsapp)+' WhatsApp clicks"><i style="height:'+(d.views/max*100)+'%"></i><i style="height:'+(d.whatsapp/max*100)+'%"></i></div>').join('');
 $('#activity-chart').setAttribute('aria-label','Daily aggregate, '+num(views)+' page views and '+num(wa)+' WhatsApp clicks in '+r.days+' days.');
 $('#analytics-start').textContent=r.start;$('#analytics-end').textContent=r.end;
 $('#analytics-empty').hidden=r.products.length!==0;
 $('#analytics-products').innerHTML=r.products.map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+num(p.views)+'</td><td>'+num(p.enquiries)+'</td><td>'+num(p.bagRequests)+'</td><td>'+num(p.added)+'</td></tr>').join('');
 $('#analytics-other').innerHTML=[['Shop page views',t.shop_view],['Quote bag views',t.bag_view],['Quote bag WhatsApp clicks',t.bag_checkout],['Call clicks',t.call_click],['Promotion clicks',t.promo_click]].map(([k,v])=>'<span class="analytics-chip">'+esc(k)+' <b>'+num(v)+'</b></span>').join('');
 $('#download-analytics').disabled=false;
}
async function loadAnalytics(){
 const token=++reportRequest;$('#analytics-period').textContent='Loading analytics…';$('#refresh-analytics').disabled=true;$('#download-analytics').disabled=true;
 try{let r=await admin.api('/analytics?days='+Number($('#analytics-days').value));if(token!==reportRequest)return;report=r;analyticsLoaded=true;renderReport(r);}
 catch(err){if(token===reportRequest){$('#analytics-period').textContent='Could not load analytics.';admin.notice(err.message,true);}}
 finally{if(token===reportRequest)$('#refresh-analytics').disabled=false;}
}
$('#analytics-days').addEventListener('change',loadAnalytics);$('#refresh-analytics').addEventListener('click',loadAnalytics);
$('#download-analytics').addEventListener('click',()=>{
 if(!report)return;
 const rows=[['Day (IST)','Visits','Page views','Product views','WhatsApp clicks'],...report.series.map(r=>[r.day,r.visits,r.views,r.productViews,r.whatsapp])];
 const data=rows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
 const url=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download='vidhan-website-analytics-'+report.start+'-to-'+report.end+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
window.addEventListener('vp:admin-ready',()=>loadSettings());
window.addEventListener('vp:admin-tab',e=>{if(e.detail?.tab==='analytics')loadAnalytics();if(e.detail?.tab==='content'&&!settings)loadSettings();});
loadSettings();
})();
