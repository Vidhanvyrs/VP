(() => {
'use strict';
const products = window.VP_PRODUCTS || [];
const getProduct = id => products.find(p => p.id === Number(id));
const CART_KEY = 'vidhan-quote-bag-v1';
const $ = (selector, root=document) => root.querySelector(selector);
const all = (selector, root=document) => [...root.querySelectorAll(selector)];
const qty = value => Math.max(1, Math.min(10000, Math.floor(Number(value) || 1)));
const esc = x => String(x ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let tempCart=[];
function readBag(){
  try{
    const raw=JSON.parse(localStorage.getItem(CART_KEY)||'[]');
    return Array.isArray(raw)?raw.filter(x=>getProduct(x.id)).map(x=>({...x,quantity:qty(x.quantity)})):[];
  }catch(e){return tempCart;}
}
function saveBag(list){tempCart=list;try{localStorage.setItem(CART_KEY,JSON.stringify(list));}catch(e){} updateCount();}
function updateCount(){const c=readBag().length;all('[data-cart-count]').forEach(el=>{el.textContent=c;el.closest('a')?.setAttribute('aria-label','Quote bag, '+c+' selection'+(c===1?'':'s'));});}
window.addEventListener('storage',()=>{updateCount();if($('#cart-items'))renderBag()});
function whatsappURL(message){return 'https://wa.me/'+(window.VP_STORE_CONFIG?.whatsapp||'919928006520')+'?text='+encodeURIComponent(message);}
function lineText(item){
 const p=getProduct(item.id);
 if(!p)return '';
 return [p.name,'Quantity: '+item.quantity,item.option&&item.option!==p.options[0]?p.optionLabel+': '+item.option:'',item.size?'Size / details: '+item.size:'',item.note?'Notes: '+item.note:''].filter(Boolean).join('\n');
}
function getSelection(form){
 const id=Number(form.dataset.product);
 return {id,quantity:qty($('#product-qty').value),option:$('#product-option').value,size:$('#product-size').value.trim(),note:$('#product-note').value.trim()};
}
updateCount();
const shopGrid=$('#shop-grid');
if(shopGrid){
 const cards=all('.shop-card',shopGrid), filters=all('[data-shop-filter]'), search=$('#shop-search'), sort=$('#shop-sort');
 const urlParams=new URLSearchParams(location.search);
 let category=filters.some(f=>f.dataset.shopFilter===urlParams.get('category'))?urlParams.get('category'):'All';
 search.value=urlParams.get('q')||'';
 function render(){
  let query=search.value.toLowerCase().trim();
  filters.forEach(f=>{const selected=f.dataset.shopFilter===category;f.classList.toggle('active',selected);f.setAttribute('aria-pressed',selected);});
  let ordered=[...cards];
  if(sort.value!=='featured') ordered.sort((a,b)=>{let aa=getProduct(a.dataset.id).name,bb=getProduct(b.dataset.id).name;return sort.value==='az'?aa.localeCompare(bb):bb.localeCompare(aa)});
  let count=0;
  ordered.forEach(c=>{
   const p=getProduct(c.dataset.id), haystack=[p.name,p.kind,p.category,p.description,...p.uses].join(' ').toLowerCase();
   c.hidden=(category!=='All'&&p.category!==category)||!query.split(/\s+/).every(word=>haystack.includes(word));if(!c.hidden)count++;
   shopGrid.appendChild(c);
  });
  $('#shop-count').textContent=count+' product'+(count===1?'':'s');
  $('#no-results').hidden=count!==0;
  const newParams=new URLSearchParams();if(category!=='All')newParams.set('category',category);if(search.value.trim())newParams.set('q',search.value.trim());
  const qs=newParams.toString();history.replaceState(null,'',location.pathname+(qs?'?'+qs:''));
 }
 filters.forEach(f=>f.addEventListener('click',()=>{category=f.dataset.shopFilter;render()}));
 search.addEventListener('input',render);sort.addEventListener('change',render);
 $('#reset-shop').addEventListener('click',()=>{category='All';search.value='';sort.value='featured';render()});
 render();
}
const form=$('#product-form');
if(form){
 const p=getProduct(form.dataset.product), field=$('#product-qty'), feedback=$('#add-feedback');
 function setDirectLink(){const item=getSelection(form);$('#direct-wa').href=whatsappURL('Hello Vidhan Publicity! I would like a quote for:\n\n'+lineText(item)+'\n\nPlease confirm price, availability and pickup/delivery options. Thank you!');}
 all('[data-qty]').forEach(b=>b.addEventListener('click',()=>{field.value=qty(qty(field.value)+Number(b.dataset.qty));feedback.textContent='';setDirectLink();}));
 field.addEventListener('change',()=>{field.value=qty(field.value);setDirectLink();});
 form.addEventListener('input',setDirectLink);form.addEventListener('change',setDirectLink);setDirectLink();
 form.addEventListener('submit',e=>{
  e.preventDefault();const item=getSelection(form);field.value=item.quantity;let bag=readBag();
  const matching=bag.find(x=>x.id===item.id&&x.option===item.option&&x.size===item.size&&x.note===item.note);
  if(matching)matching.quantity=qty(matching.quantity+item.quantity);else bag.push({...item,key:(crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random())});
  saveBag(bag);window.dispatchEvent(new CustomEvent('vp:bag-added',{detail:{id:item.id}}));feedback.innerHTML='Added to your quote bag. <a href="/cart/">View quote bag</a>';
 });
 const photo=$('#main-product-image'), caption=$('#image-caption'), dlg=$('#image-dialog');
 all('.thumb').forEach(btn=>btn.addEventListener('click',()=>{
  photo.src=btn.dataset.src;caption.textContent=btn.dataset.caption;
  all('.thumb').forEach(t=>{const active=t===btn;t.classList.toggle('active',active);t.setAttribute('aria-pressed',String(active));});
 }));
 $('#expand-image').addEventListener('click',()=>{ $('#zoom-image').src=photo.src;$('#zoom-caption').textContent=caption.textContent;dlg.showModal();});
 $('#close-image').addEventListener('click',()=>dlg.close());
 dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
}
function renderBag(){
 const target=$('#cart-items');if(!target)return;
 const bag=readBag();
 $('#cart-empty').hidden=bag.length!==0;$('#cart-layout').hidden=bag.length===0;target.innerHTML=bag.map((item,i)=>{
 const p=getProduct(item.id);
 return '<article class="cart-item"><a href="/product/'+p.id+'/"><img src="'+p.image+'" alt="'+esc(p.name)+'"></a><div><h3><a href="/product/'+p.id+'/">'+esc(p.name)+'</a></h3><p>'+esc(item.option||p.options[0])+'</p>'+(item.size?'<p>'+esc(item.size)+'</p>':'')+(item.note?'<p>'+esc(item.note)+'</p>':'')+'<div class="cart-entry-actions"><label for="line-qty-'+i+'">Qty</label><input data-line="'+i+'" id="line-qty-'+i+'" type="number" min="1" max="10000" value="'+item.quantity+'" aria-label="Quantity for '+esc(p.name)+'"><button type="button" class="remove-item" data-remove="'+i+'">Remove</button></div></div></article>';
 }).join('');
 $('#cart-lines').textContent=bag.length;
 $('#cart-quantity').textContent=bag.reduce((n,x)=>n+x.quantity,0);
 all('[data-remove]',target).forEach(btn=>btn.addEventListener('click',()=>{let current=readBag();current.splice(Number(btn.dataset.remove),1);saveBag(current);renderBag();}));
 all('[data-line]',target).forEach(input=>input.addEventListener('change',()=>{let current=readBag();const line=current[Number(input.dataset.line)];if(line){line.quantity=qty(input.value);saveBag(current);renderBag()}}));
 setCheckoutLink();
}
function setCheckoutLink(){
 const bag=readBag();if(!bag.length)return;
 const details=bag.map((item,i)=> (i+1)+'. '+lineText(item)).join('\n\n');
 const name=$('#customer-name').value.trim(),date=$('#customer-date').value,note=$('#customer-note').value.trim();
 const message=['Hello Vidhan Publicity! I would like a quote for the following products:',details,name?'Name / business: '+name:'',date?'Needed by: '+date:'',note?'Other requirements: '+note:'','Please confirm price, availability, artwork approval and pickup/delivery options. Thank you!'].filter(Boolean).join('\n\n');
 $('#checkout-wa').href=whatsappURL(message);
}
if($('#cart-items')){
 renderBag();
 all('#customer-name,#customer-date,#customer-note').forEach(el=>{el.addEventListener('input',setCheckoutLink);el.addEventListener('change',setCheckoutLink)});
}
})();
