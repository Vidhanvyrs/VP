(() => {
'use strict';
const $=(s,root=document)=>root.querySelector(s), all=(s,root=document)=>[...root.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let state={products:[],categories:[],staff:[],log:[],user:null},editing=null,images=[],busy=false,uploading=false,confirmResolve=null;
const editor=$('#editor'),form=$('#editor-form');
function notice(message,error=false){const n=$('#notice');n.textContent=message;n.classList.toggle('error',error);n.hidden=false;clearTimeout(notice.timer);notice.timer=setTimeout(()=>n.hidden=true,6500)}
function formError(message){$('#editor-alert').textContent=message;$('#editor-alert').hidden=!message;if(message)$('#editor-alert').scrollIntoView({block:'nearest'});}
async function api(path, options={}){
 const headers=new Headers(options.headers||{});if(options.body && typeof options.body==='string')headers.set('Content-Type','application/json');
 let response;try{response=await fetch('/api/admin'+path,{...options,headers,credentials:'same-origin',cache:'no-store'})}catch{throw Error('Connection failed. Check your internet and try again.')}
 let result;try{result=await response.json()}catch{throw Error(response.status===403?'Admin access expired. Please sign in again.':'Unexpected server response. Try again.')}
 if(!response.ok)throw Error(result.error||'Could not save. Try again.');return result;
}
function humanTime(t){if(!t)return 'Original catalogue';const d=new Date(t.includes('T')?t:t.replace(' ','T')+'Z');return Number.isNaN(d.getTime())?t:d.toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});}
function currentStats(){
 const a=state.products.filter(p=>p.state==='active').length,h=state.products.filter(p=>p.state==='hidden').length,t=state.products.filter(p=>p.state==='deleted').length;
 $('#stat-all').textContent=a+h;$('#stat-active').textContent=a;$('#stat-hidden').textContent=h;$('#stat-deleted').textContent=t;
}
function renderFilters(){
 const list=$('#category-filter'),selected=list.value;
 list.replaceChildren(new Option('All categories','all'));
 state.categories.forEach(c=>list.add(new Option(c,c)));
 list.value=[...list.options].some(o=>o.value===selected)?selected:'all';
 const dataList=$('#category-options');dataList.replaceChildren(...state.categories.map(c=>new Option(c,c)));
}
function getFiltered(){
 const q=$('#search').value.trim().toLowerCase().split(/\s+/),c=$('#category-filter').value,s=$('#status-filter').value;
 return state.products.filter(p=>(s==='all'?p.state!=='deleted':p.state===s)&&(c==='all'||p.category===c)&&q.every(x=>[p.name,p.kind,p.category,p.description].join(' ').toLowerCase().includes(x)));
}
function renderProducts(){
 const products=getFiltered();
 $('#catalog-status').textContent=products.length+' product'+(products.length===1?'':'s');
 $('#products').innerHTML=products.length?products.map(p=>{
 const status=p.state==='active'?'Visible':p.state==='hidden'?'Hidden':'Trash';
 const actions=p.state==='deleted'?'<button class="row-action" data-action="restore" data-id="'+p.id+'">Restore as hidden</button>':'<button class="row-edit" data-action="edit" data-id="'+p.id+'">Edit</button>'+(p.state==='active'?'<button class="row-action" data-action="hide" data-id="'+p.id+'">Hide</button>':'<button class="row-action" data-action="show" data-id="'+p.id+'">Show</button>')+'<button class="row-trash" data-action="trash" data-id="'+p.id+'">Trash</button>'+(p.state==='active'?'<a class="row-action" href="/product/'+p.id+'/" target="_blank" rel="noopener noreferrer" aria-label="View '+esc(p.name)+'">View</a>':'');
 return '<article class="product-row"><img class="thumb" src="'+esc(p.images[0]?.url||'')+'" alt="" loading="lazy"><div class="product-meta"><h3>'+esc(p.name)+'</h3><p>'+esc(p.kind)+' · '+p.images.length+' image'+(p.images.length===1?'':'s')+' · #'+p.id+'</p></div><span class="category-col">'+esc(p.category)+'</span><div><span class="status-tag '+esc(p.state)+'">'+status+'</span></div><div class="row-actions">'+actions+'</div></article>';
 }).join(''):'<div class="empty">No matching products. Try changing your filters.</div>';
}
function renderStaff(){
 $('#signed-in-email').textContent=state.user?.email||'';$('#signed-in-role').textContent=state.user?.owner?'Store owner':'Administrator';$('#staff-form').hidden=!state.user?.owner;
 $('#staff-list').innerHTML=state.user?.owner?(state.staff.length?state.staff.map(s=>'<div class="staff-row"><div><strong>'+esc(s.email)+'</strong><p style="font-size:13px;color:#627b90;margin:3px 0">Administrator · '+esc(humanTime(s.created_at))+'</p></div><button class="secondary" data-remove-staff="'+esc(s.email)+'" type="button">Remove access</button></div>').join(''):'<div class="empty">No additional administrators yet.</div>'):'<p style="color:#597087">Only the owner can manage team roles.</p>';
}
function renderActivity(){
 $('#activity-list').innerHTML=state.log.length?state.log.map(l=>'<div class="log-row"><div><strong>'+esc(l.action)+'</strong><p>'+esc(l.detail||'')+' · '+esc(l.actor)+'</p></div><time>'+esc(humanTime(l.created_at))+'</time></div>').join(''):'<div class="empty">No changes recorded yet.</div>';
}
async function refresh(silent=false){
 try{
 const next=await api('/bootstrap');state=next;
 currentStats();renderFilters();renderProducts();renderStaff();renderActivity();$('#new-product').disabled=false;window.dispatchEvent(new CustomEvent('vp:admin-ready'));
 }catch(e){$('#catalog-status').textContent='Unable to load products.';notice(e.message,true);throw e;}
 if(!silent)notice('Catalogue refreshed.');
}
function confirmAction(title,message,label='Confirm',danger=true){
 if(confirmResolve)confirmResolve(false);
 $('#confirm-title').textContent=title;$('#confirm-message').textContent=message;$('#accept-confirm').textContent=label;$('#accept-confirm').className=danger?'danger':'primary';
 $('#confirm-dialog').showModal();return new Promise(resolve=>{confirmResolve=resolve;});
}
function closeConfirm(ok){$('#confirm-dialog').close();const resolve=confirmResolve;confirmResolve=null;if(resolve)resolve(ok);}
$('#cancel-confirm').addEventListener('click',()=>closeConfirm(false));$('#accept-confirm').addEventListener('click',()=>closeConfirm(true));
$('#confirm-dialog').addEventListener('cancel',e=>{e.preventDefault();closeConfirm(false)});
function setBusy(value){busy=value;$('#save-product').disabled=value||uploading;$('#cancel-editor').disabled=value||uploading;$('#close-editor').disabled=value||uploading;$('#image-files').disabled=value||uploading}
function openEditor(p=null){
 editing=p;images=p?p.images.map(x=>({...x})):[];busy=false;uploading=false;setBusy(false);formError('');
 $('#editor-title').textContent=p?'Edit product':'Add product';
 $('#f-name').value=p?.name||'';$('#f-category').value=p?.category||'';$('#f-kind').value=p?.kind||'';$('#f-description').value=p?.description||'';
 $('#f-order').value=p?.sortOrder??Math.max(0,...state.products.map(x=>x.sortOrder||0))+10;
 $('#f-option-label').value=p?.optionLabel||'Material / finish';$('#f-size-label').value=p?.sizeLabel||'Size / custom requirements';
 $('#f-options').value=(p?.options||[]).filter(x=>x!=='Not sure — advise me').join('\n');$('#f-uses').value=(p?.uses||[]).join('\n');$('#f-state').value=p?.state||'hidden';$('#upload-state').textContent='';
 renderImages();editor.showModal();$('#f-name').focus();
}
function renderImages(){
 $('#image-grid').innerHTML=images.length?images.map((img,i)=>'<div class="image-box"><img src="'+esc(img.url)+'" alt="Product photo '+(i+1)+'">'+(i===0?'<span class="cover-tag">Cover</span>':'')+'<input data-caption="'+i+'" aria-label="Caption for image '+(i+1)+'" value="'+esc(img.caption||'Product example')+'" maxlength="100"><div class="img-controls"><button type="button" data-im-action="left" data-index="'+i+'" '+(i===0?'disabled':'')+'>Earlier</button><button type="button" data-im-action="right" data-index="'+i+'" '+(i===images.length-1?'disabled':'')+'>Later</button><button type="button" data-im-action="remove" data-index="'+i+'">Remove</button></div></div>').join(''):'<div class="image-empty">No images yet. Upload at least one photo or design to save this product.</div>';
}
$('#image-grid').addEventListener('input',e=>{if(e.target.matches('[data-caption]')){let n=Number(e.target.dataset.caption);if(images[n])images[n].caption=e.target.value}});
$('#image-grid').addEventListener('click',e=>{const button=e.target.closest('[data-im-action]');if(!button||uploading||busy)return;const i=Number(button.dataset.index),action=button.dataset.imAction;if(action==='remove')images.splice(i,1);else{const j=i+(action==='left'?-1:1);if(j>=0&&j<images.length)[images[i],images[j]]=[images[j],images[i]];}renderImages();});
async function prepareImage(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose JPG, PNG or WebP images.');
 if(file.size>40*1024*1024)throw Error('Image exceeds the 40 MB local input limit.');
 let bitmap;try{bitmap=await createImageBitmap(file)}catch{throw Error('Could not read '+file.name+'. Try a different file.');}
 const w=bitmap.width,h=bitmap.height;
 if(Math.max(w,h)<=1800&&file.size<=1.6*1024*1024){bitmap.close();return {file,width:w,height:h};}
 const ratio=Math.min(1,1800/Math.max(w,h)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));
 const ctx=canvas.getContext('2d');if(!ctx){bitmap.close();throw Error('Could not prepare image.');}
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 const blob=await new Promise(r=>canvas.toBlob(r,'image/webp',.87));if(!blob)throw Error('Image conversion failed.');
 if(blob.size>4*1024*1024)throw Error('Image needs to be smaller than 4 MB.');
 return {file:new File([blob],file.name.replace(/\.[^.]+$/,'')+'.webp',{type:'image/webp'}),width:canvas.width,height:canvas.height};
}
$('#image-files').addEventListener('change',async e=>{
 const files=[...e.target.files];e.target.value='';if(!files.length||busy||uploading)return;
 if(images.length+files.length>8){formError('Add a maximum of 8 images per product.');return}
 uploading=true;setBusy(false);formError('');let done=0;
 try{
  for(const file of files){
   $('#upload-state').textContent='Uploading '+(done+1)+' of '+files.length+'…';
   const item=await prepareImage(file),data=new FormData();data.append('image',item.file);
   const r=await api('/upload',{method:'POST',body:data});
   images.push({url:r.url,width:item.width,height:item.height,caption:'Product example'});done++;renderImages();
  }
  $('#upload-state').textContent='Uploaded '+done+' image'+(done===1?'':'s')+'. Save the product to publish them.';
 }catch(err){formError(err.message);$('#upload-state').textContent=done?done+' image(s) uploaded.':'Upload did not finish.';}
 finally{uploading=false;setBusy(false);}
});
const split=s=>s.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
form.addEventListener('submit',async e=>{
 e.preventDefault();if(busy||uploading)return;formError('');
 if(!images.length){formError('Please upload at least one product image.');return;}
 setBusy(true);
 const data={name:$('#f-name').value,kind:$('#f-kind').value,category:$('#f-category').value,description:$('#f-description').value,sortOrder:$('#f-order').value,optionLabel:$('#f-option-label').value,sizeLabel:$('#f-size-label').value,options:split($('#f-options').value),uses:split($('#f-uses').value),images,state:$('#f-state').value,version:editing?.version??0};
 try{
 const id=editing?.id, result=await api(id?'/products/'+id:'/products',{method:id?'PUT':'POST',body:JSON.stringify(data)});
 const p=result.product;editor.close();notice(p.state==='active'?'Product saved and visible in the shop.':'Product saved as hidden.');await refresh(true);
 }catch(err){formError(err.message);}
 finally{setBusy(false);}
});
async function closeEditor(){if(busy||uploading)return;editor.close();}
$('#cancel-editor').addEventListener('click',closeEditor);$('#close-editor').addEventListener('click',closeEditor);editor.addEventListener('cancel',e=>{if(busy||uploading)e.preventDefault();});
$('#new-product').addEventListener('click',()=>openEditor());
$('#products').addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]');if(!b)return;const p=state.products.find(x=>x.id===Number(b.dataset.id));if(!p)return;const action=b.dataset.action;
 if(action==='edit'){openEditor(p);return;}
 const next=action==='trash'?'deleted':action==='show'?'active':'hidden';
 if(action==='trash'&&!await confirmAction('Move to trash?','“'+p.name+'” will disappear from the shop. You can restore it later.','Move to trash'))return;
 b.disabled=true;
 try{await api('/products/'+p.id,{method:'PATCH',body:JSON.stringify({state:next,version:p.version})});notice(action==='trash'?'Product moved to trash.':action==='show'?'Product is now visible.':action==='restore'?'Product restored as hidden.':'Product hidden from the shop.');await refresh(true)}catch(e){notice(e.message,true);try{await refresh(true)}catch{}}
 finally{b.disabled=false;}
});
function renderTab(tab){all('[data-tab]').forEach(t=>{let active=t.dataset.tab===tab;t.classList.toggle('active',active);t.setAttribute('aria-pressed',String(active));$('#'+t.dataset.tab+'-panel').hidden=!active;});window.dispatchEvent(new CustomEvent('vp:admin-tab',{detail:{tab}}));}
all('[data-tab]').forEach(t=>t.addEventListener('click',()=>renderTab(t.dataset.tab)));
$('#search').addEventListener('input',renderProducts);$('#category-filter').addEventListener('change',renderProducts);$('#status-filter').addEventListener('change',renderProducts);
$('#refresh-catalog').addEventListener('click',()=>refresh().catch(()=>{}));$('#refresh-activity').addEventListener('click',()=>refresh().catch(()=>{}));
$('#staff-form').addEventListener('submit',async e=>{e.preventDefault();const email=$('#staff-email').value.trim();if(!email)return;if(!await confirmAction('Grant admin access?','This account can manage the catalogue and website content after you set their password.','Grant access',false))return;try{await api('/staff',{method:'POST',body:JSON.stringify({action:'add',email})});$('#staff-email').value='';notice('Admin role granted. Set their password using Manage passwords.');await refresh(true);}catch(err){notice(err.message,true)}});
$('#staff-list').addEventListener('click',async e=>{const b=e.target.closest('[data-remove-staff]');if(!b)return;const email=b.dataset.removeStaff;if(!await confirmAction('Remove admin role?','This account will no longer be able to manage products.','Remove access'))return;try{await api('/staff',{method:'POST',body:JSON.stringify({action:'remove',email})});notice('Admin access removed.');await refresh(true)}catch(err){notice(err.message,true)}});
window.VP_ADMIN={api,refresh,notice,prepareImage,confirmAction,getState:()=>state};
refresh(true).catch(()=>{});
})();
