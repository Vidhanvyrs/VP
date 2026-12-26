(() => {
'use strict';
if(navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true)return;
const endpoint='/api/analytics/event',path=location.pathname.replace(/\/$/,'')||'/';
function send(type,id=0){try{fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,productId:Number(id)||0}),credentials:'same-origin',cache:'no-store',keepalive:true}).catch(()=>{});}catch{}}
const validProduct=id=>(window.VP_PRODUCTS||[]).some(p=>p.id===Number(id));
function countPage(){
 try{if(!sessionStorage.getItem('vp-store-visit-v1')){sessionStorage.setItem('vp-store-visit-v1','1');send('visit');}}catch{}
 if(path==='/')send('home_view');
 else if(path==='/product')send('shop_view');
 else if(path==='/cart')send('bag_view');
 else if(/^\/product\/\d+$/.test(path)){const id=Number(path.split('/')[2]);if(validProduct(id))send('product_view',id);}
}
if(document.prerendering)document.addEventListener('prerenderingchange',countPage,{once:true});else countPage();
function selectedIDs(){try{const bag=JSON.parse(localStorage.getItem('vidhan-quote-bag-v1')||'[]');return [...new Set(Array.isArray(bag)?bag.map(x=>Number(x.id)).filter(validProduct):[])].slice(0,50);}catch{return [];}}
document.addEventListener('click',event=>{
 const a=event.target.closest?.('a');if(!a)return;let u;try{u=new URL(a.href,location.origin)}catch{return}
 if(a.dataset.promoClick)send('promo_click');
 if(u.protocol==='tel:')send('call_click');
 if(u.hostname!=='wa.me')return;
 if(a.id==='checkout-wa'){send('bag_checkout');selectedIDs().forEach(id=>send('bag_product_click',id));return;}
 const article=a.closest('.shop-card,.product-card');let id=Number(article?.dataset.id||document.querySelector('main[data-product-id]')?.dataset.productId||0);
 if(!validProduct(id))id=0;send('whatsapp_click',id);
},true);
window.addEventListener('vp:bag-added',e=>{const id=Number(e.detail?.id);if(validProduct(id))send('add_to_bag',id);});
})();
