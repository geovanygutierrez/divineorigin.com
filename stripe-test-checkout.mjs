import http from 'node:http';
import {readFile,readFileSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {randomUUID,createHmac,createHash,timingSafeEqual} from 'node:crypto';
import assert from 'node:assert/strict';
const catalog = new Map();
const rows=[
['archive-tee','Archive Tee',5000,['Ivory','Sand','Warm Taupe']],
['emblem-tee','Emblem Tee',5000,['Washed Onyx','Espresso','Dark Chocolate']],
['foundation-tee','Foundation Tee',5000,['Warm Taupe','Sand','Espresso']],
['heritage-tee','Heritage Tee',5000,['Dark Chocolate','Espresso','Washed Onyx']],
['crest-tee','Crest Tee',5000,['Ivory','Sand','Dark Chocolate']],
['origin-tee','Origin Tee',5000,['Washed Onyx','Warm Taupe','Espresso']],
['covenant-tee','Covenant Tee',5000,['Sand','Warm Taupe','Espresso']],
['signature-tee','Signature Tee',5000,['Dark Chocolate','Espresso','Washed Onyx']],
['emblem-hoodie','Emblem Hoodie',7000,['Ivory','Sand','Warm Taupe']],
['archive-hoodie','Archive Hoodie',7000,['Washed Onyx','Espresso','Dark Chocolate']],
['foundation-hoodie','Foundation Hoodie',7000,['Sand','Warm Taupe','Espresso']],
['origin-hoodie','Origin Hoodie',7000,['Espresso','Warm Taupe','Washed Onyx']]];
for(const [id,name,price,colors] of rows)colors.forEach((color,i)=>catalog.set(id+(i?'-color-'+i:''),{name,price,color}));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sizeSet=new Set(['S','M','L','XL','XXL']);
function validate(items){
 if(!Array.isArray(items)||!items.length||items.length>100)throw Error('Invalid cart');
 const seen=new Set();let quantity=0,subtotal=0;
 const lines=items.map(i=>{
  const v=i&&catalog.get(i.id);
  if(!v||!sizeSet.has(i.size)||!Number.isInteger(i.qty)||i.qty<1||i.qty>99||seen.has(i.id+'|'+i.size))throw Error('Invalid product, size or quantity');
  seen.add(i.id+'|'+i.size);quantity+=i.qty;subtotal+=v.price*i.qty;
  if(quantity>100)throw Error('Maximum 100 test items');
  return {id:i.id,size:i.size,qty:i.qty,...v};
 });
 return {lines,subtotal,total:subtotal+500};
}
function sessionParams(cart,origin,guest){
 const p=new URLSearchParams({mode:'payment',success_url:origin+'/?session_id={CHECKOUT_SESSION_ID}#checkout',cancel_url:origin+'/#shopping-bag','shipping_address_collection[allowed_countries][0]':'US','shipping_options[0][shipping_rate_data][display_name]':'Standard US shipping (test)','shipping_options[0][shipping_rate_data][type]':'fixed_amount','shipping_options[0][shipping_rate_data][fixed_amount][amount]':'500','shipping_options[0][shipping_rate_data][fixed_amount][currency]':'usd','automatic_tax[enabled]':'false','phone_number_collection[enabled]':'true','metadata[store]':'eternals-test','metadata[customer_confirmation]':'v1','metadata[guest]':guest,'metadata[expected_total]':String(cart.total),'payment_intent_data[metadata][store]':'eternals-test'});
 cart.lines.forEach((v,n)=>{const x='line_items['+n+']';p.set(x+'[quantity]',String(v.qty));p.set(x+'[price_data][currency]','usd');p.set(x+'[price_data][unit_amount]',String(v.price));p.set(x+'[price_data][product_data][name]',v.name+' — '+v.color+' / '+v.size);p.set(x+'[price_data][product_data][metadata][variant]',v.id);p.set(x+'[price_data][product_data][metadata][size]',v.size);p.set(x+'[price_data][product_data][images][0]',origin+'/'+productPhotos.get(v.id)[0]);});
 return p;
}
function isPaid(s,guest){
 return s?.livemode===false&&s?.metadata?.store==='eternals-test'&&s.metadata.guest===guest&&s.currency==='usd'&&s.amount_total===Number(s.metadata.expected_total)&&s.status==='complete'&&s.payment_status==='paid';
}
const root=resolve('public');
const original=readFileSync(resolve(root,'index.html'),'utf8')
 .replace('<div class="subtitle">DIVINE ORIGIN</div>','<div class="subtitle">BORN WITH PURPOSE</div>')
 .replace('<div class="footer">ETERNALS / DIVINE ORIGIN / CORE COLLECTION</div>','<div class="footer">ETERNALS / BORN WITH PURPOSE / CORE COLLECTION</div>');
// Preserve the source storefront's exact selected-color gallery assets.
const productPhotos=new Map();
for(const id of catalog.keys()){
 const tag='<section class="detail-page" id="'+id+'">';
 const begin=original.indexOf(tag);
 if(begin<0)throw Error('Missing catalog section: '+id);
 const section=original.slice(begin,original.indexOf('</section>',begin));
 const gallery=section.match(/<div[^>]*class="gallery"[^>]*>([\s\S]*?)<\/div>/)?.[1]||'';
 const imgs=[...gallery.matchAll(/<img\b[^>]*\bsrc="(images\/[a-f0-9]+\.webp)"[^>]*>/g)].map(m=>m[1]);
 if(!imgs.length)throw Error('Missing product images: '+id);
 productPhotos.set(id,[...new Set(imgs)]);
}
const start=original.indexOf("checkoutStart.addEventListener('click',async()=>");
const end=original.indexOf('routeCheckout();checkReturn();',start);
if(start<0||end<0)throw Error('Checkout patch markers not found');
const browser=String.raw`const directCheckout=document.querySelector('#shopping-bag .bag-checkout');
const bagPaymentMessage=document.createElement('p');bagPaymentMessage.setAttribute('role','status');bagPaymentMessage.setAttribute('aria-live','polite');bagPaymentMessage.className='bag-note';directCheckout.after(bagPaymentMessage);
async function openStripeCheckout(event){event.preventDefault();if(busy||checkingReturn||new URLSearchParams(location.search).has('session_id')||!bag.length)return;busy=true;checkoutStart.disabled=true;directCheckout.setAttribute('aria-disabled','true');directCheckout.textContent='Opening secure checkout…';checkoutMessage.textContent='Opening Stripe test checkout…';bagPaymentMessage.textContent='Opening Stripe secure payment…';let redirected=false;try{const cart=JSON.stringify(bag);let saved;try{saved=JSON.parse(sessionStorage.getItem('eternals-attempt')||'null');}catch{}if(!saved||saved.cart!==cart){saved={cart,attempt:crypto.randomUUID()};sessionStorage.setItem('eternals-attempt',JSON.stringify(saved));}const r=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:bag,attempt:saved.attempt})});const d=await r.json();if(!r.ok||!d.url)throw Error(d.error||'Checkout unavailable');if(!d.url.startsWith('https://checkout.stripe.com/'))throw Error('Invalid checkout destination');location.assign(d.url);redirected=true;}catch(e){checkoutMessage.textContent=e.message;bagPaymentMessage.textContent=e.message;}finally{if(!redirected){busy=false;checkoutStart.disabled=false;directCheckout.removeAttribute('aria-disabled');directCheckout.textContent='Checkout';}}}
directCheckout.addEventListener('click',openStripeCheckout);checkoutStart.addEventListener('click',openStripeCheckout);
window.addEventListener('pageshow',()=>{busy=false;checkoutStart.disabled=false;directCheckout.removeAttribute('aria-disabled');directCheckout.textContent='Checkout';bagPaymentMessage.textContent='';});
let checkingReturn=false;
const retryVerification=document.createElement('button');
retryVerification.type='button';retryVerification.textContent='Check payment status again';retryVerification.hidden=true;retryVerification.className=checkoutStart.className;checkoutMessage.after(retryVerification);
checkoutMessage.setAttribute('role','status');checkoutMessage.setAttribute('aria-live','polite');
retryVerification.addEventListener('click',()=>checkReturn());
async function checkReturn(){
 const sid=new URLSearchParams(location.search).get('session_id');if(!sid||checkingReturn)return;
 checkingReturn=true;location.hash='checkout';checkoutStart.hidden=true;retryVerification.hidden=true;checkoutMessage.textContent='Verifying test payment…';
 try{
  const r=await fetch('/api/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:sid})});
  const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to verify payment');
  if(d.paid){bag=[];save();render();showOrder();sessionStorage.removeItem('eternals-attempt');checkoutMessage.textContent='Test payment verified by Stripe. No real charge was made.';history.replaceState(null,'',location.pathname+'#checkout');}
  else if(d.state==='expired'){sessionStorage.removeItem('eternals-attempt');checkoutStart.hidden=false;checkoutMessage.textContent='Your previous checkout expired without a payment. You may start a new test checkout.';history.replaceState(null,'',location.pathname+'#checkout');}
  else if(d.state==='open'){checkoutStart.hidden=false;checkoutMessage.textContent='Payment is not complete. You can return to your existing checkout.';history.replaceState(null,'',location.pathname+'#checkout');}
  else{checkoutMessage.textContent='Payment is not confirmed yet. Check its status again before placing another order.';retryVerification.hidden=false;}
 }catch{checkoutMessage.textContent='We could not verify your payment right now. Please check its status again before attempting another purchase.';retryVerification.hidden=false;}
 finally{checkingReturn=false;}
}

`;
const page=(original.slice(0,start)+browser+original.slice(end)).replace('<a class="bag-checkout" href="#checkout">Checkout</a>','<a class="bag-checkout" href="#checkout" style="display:block;text-align:center;background:#5b4333;color:#fff;cursor:pointer">Checkout</a>');
if(process.argv.includes('--self-test')){
 assert.ok(page.includes('<div class="subtitle">BORN WITH PURPOSE</div>'));
 assert.ok(page.includes('<div class="footer">ETERNALS / BORN WITH PURPOSE / CORE COLLECTION</div>'));
 assert.equal(catalog.size,36);
 for(const [id,v] of catalog){const cart=validate([{id,size:'M',qty:1}]);assert.equal(cart.total,v.price+500);assert.ok(original.includes('id="'+id+'"'));}
 const cart=validate([{id:'archive-tee',size:'M',qty:2},{id:'origin-hoodie',size:'XL',qty:1}]);
 assert.equal(cart.total,17500);
 const params=sessionParams(cart,'https://example.com','guest');
 assert.equal(params.get('line_items[0][price_data][unit_amount]'),'5000');
 assert.equal(params.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'),'500');
 assert.equal(params.has('payment_method_types[0]'),false);
 for(const items of [[],[{id:'bad',size:'M',qty:1}],[{id:'archive-tee',size:'M',qty:0}],[{id:'archive-tee',size:'XS',qty:1}],[{id:'archive-tee',size:'M',qty:1},{id:'archive-tee',size:'M',qty:1}]])assert.throws(()=>validate(items));
 const session={livemode:false,metadata:{store:'eternals-test',guest:'guest',expected_total:'17500'},currency:'usd',amount_total:17500,status:'complete',payment_status:'paid'};
 assert.equal(isPaid(session,'guest'),true);assert.equal(isPaid(session,'other'),false);assert.equal(isPaid({...session,payment_status:'unpaid'},'guest'),false);assert.equal(isPaid({...session,amount_total:1},'guest'),false);assert.equal(isPaid({...session,livemode:true},'guest'),false);
 assert.equal(page.includes('Public preview only — payments are not connected yet.'),false);
 assert.ok(page.includes("fetch('/api/checkout'"));
 assert.ok(page.includes("directCheckout.addEventListener('click',openStripeCheckout)"));
 assert.ok(page.includes('event.preventDefault();if(busy||checkingReturn||'));assert.ok(browser.includes('retryVerification.hidden=false'));assert.ok(browser.includes("d.state==='expired'"));
 assert.equal(params.get('cancel_url'),'https://example.com/#shopping-bag');
 assert.ok(page.includes("location.assign(d.url)"));
 new Function(browser);
 assert.equal(productPhotos.size,36);
 for(const assets of productPhotos.values())for(const p of assets)assert.ok(readFileSync(resolve(root,p)).length>0);
 assert.equal(params.get('phone_number_collection[enabled]'),'true');
 assert.equal(params.get('line_items[0][price_data][product_data][images][0]'),'https://example.com/'+productPhotos.get('archive-tee')[0]);
 const demo={...session,id:'cs_test_demo',customer_details:{name:'Test Buyer',email:'test@example.com',phone:'5550100'},shipping_details:{name:'Test Buyer',address:{line1:'123 Test Street',city:'Test City',state:'CO',postal_code:'80014',country:'US'}}};
 const fakeItems=[{quantity:2,amount_total:10000,price:{product:{metadata:{variant:'archive-tee',size:'M'}}}},{quantity:1,amount_total:7000,price:{product:{metadata:{variant:'origin-hoodie',size:'XL'}}}}];
 const notification=orderEmail(demo,fakeItems,'https://example.com','orders@example.com','Store <orders@example.com>');
 assert.ok(notification.text.includes('123 Test Street'));assert.ok(notification.text.includes('Archive Tee'));assert.ok(notification.text.includes('USD $175.00'));assert.ok(notification.attachments.length>=2);assert.ok(notification.html.includes('cid:ed-brand-logo'));assert.ok(notification.html.includes('cid:eternals-2'));assert.ok(notification.attachments.every(a=>a.content_id&&['image/webp','image/png'].includes(a.content_type)));assert.ok(!notification.text.includes('https://'));assert.ok(orderEmail(demo,fakeItems,'https://example.com','orders@example.com','Store <orders@example.com>',true).html.includes('SIMULATED ORDER'));
 const receipt=customerConfirmation(demo,fakeItems,'https://example.com','test@example.com','Store <orders@example.com>');
 assert.deepEqual(receipt.to,['test@example.com']);assert.ok(receipt.html.includes('Thank you for your order'));assert.ok(receipt.html.includes('2 × Archive Tee'));assert.ok(receipt.text.includes('$175.00'));assert.ok(receipt.html.includes('SANDBOX TEST'));assert.ok(receipt.attachments.length<=notification.attachments.length);assert.ok(!receipt.text.includes('print-ready'));
 assert.throws(()=>customerConfirmation({...demo,payment_status:'unpaid'},fakeItems,'https://example.com','test@example.com','Store <orders@example.com>'));
 assert.equal(params.get('metadata[customer_confirmation]'),'v1');
 assert.throws(()=>orderEmail({...demo,payment_status:'unpaid'},fakeItems,'https://example.com','orders@example.com','Store <orders@example.com>'));
 assert.throws(()=>orderEmail(demo,[{...fakeItems[0],amount_total:1},fakeItems[1]],'https://example.com','orders@example.com','Store <orders@example.com>'));
 const limiter=checkoutLimiter(),t=60000;
 for(let i=0;i<12;i++)assert.ok(limiter('guest','/api/checkout',t));
 assert.equal(limiter('guest','/api/checkout',t),false);assert.ok(limiter('guest','/api/status',t));assert.ok(limiter('other','/api/checkout',t));assert.ok(limiter('guest','/api/checkout',t+60000));
 const overall=checkoutLimiter();for(let i=0;i<120;i++)assert.ok(overall('g'+i,'/api/checkout',t));assert.equal(overall('extra','/api/checkout',t),false);assert.ok(overall('extra','/api/checkout',t+60000));
 const raw=Buffer.from('{"type":"checkout.session.completed"}'),now=Math.floor(Date.now()/1000),wh='whsec_test';
 const sig=createHmac('sha256',wh).update(String(now)+'.').update(raw).digest('hex');
 assert.ok(validSignature(raw,'t='+now+',v1='+sig,wh,now));assert.ok(!validSignature(Buffer.from('{}'),'t='+now+',v1='+sig,wh,now));assert.ok(!validSignature(raw,'t='+now+',v1='+sig,wh,now+301));
 const samplePassword='example-test-password-12345';
 assert.ok(adminAuth('Basic '+Buffer.from('owner:'+samplePassword).toString('base64'),samplePassword));
 assert.equal(adminAuth('Basic '+Buffer.from('owner:wrong').toString('base64'),samplePassword),false);
 assert.equal(adminAuth('Basic '+Buffer.from('owner:short').toString('base64'),'short'),false);
 assert.equal(adminAuth(undefined,samplePassword),false);
 assert.ok(adminOrder(demo));assert.equal(adminOrder({...demo,metadata:{...demo.metadata,store:'other-store'}}),false);assert.equal(adminOrder({...demo,livemode:true}),false);assert.equal(adminOrder({...demo,payment_status:'unpaid'}),false);
 assert.equal(adminEscape('<script>'),'&lt;script&gt;');assert.ok(adminHtml('Test','<p>Safe</p>').includes('SANDBOX ONLY'));
 assert.equal(adminUnitCost('archive-tee-color-1'),4000);assert.equal(adminUnitCost('origin-hoodie'),8000);assert.equal(adminUnitCost('origin-pants'),8000);assert.equal(adminUnitCost('unknown'),null);
 const est=adminEstimate(demo,fakeItems);assert.equal(est.cost,16000);assert.equal(est.merch,17000);assert.equal(est.margin,1000);assert.equal(est.shipping,500);assert.equal(est.units,3);assert.equal(adminEstimate(demo,[]),null);
 assert.ok(adminChart([{day:'2026-12-09',margin:-1000}],'margin',adminMoney).includes('negative'));assert.ok(adminChart([{day:'2026-12-09',revenue:5500},{day:'2026-12-10',revenue:0}],'revenue',adminMoney).includes('data-points'));const combined=adminChart([{day:'2026-12-09',revenue:5500,margin:1000,cost:4000},{day:'2026-12-10',revenue:0,margin:-200,cost:200}],'revenue',adminMoney,true);assert.ok(combined.includes('#55a7ff')&&combined.includes('#38df9b')&&combined.includes('dot2')&&combined.includes('dot3')&&combined.includes('#ff6477')&&combined.includes('negative'));assert.ok(!combined.includes('NaN'));assert.equal(adminTab('unknown'),'overview');assert.equal(adminTab('analytics'),'analytics');assert.ok(adminNav('orders').includes('aria-current="page" class="selected"'));assert.ok(adminOverviewChart([{day:'2026-12-09',revenue:5500,margin:1000,cost:4000}],true).includes('#ff6477'));assert.ok(combined.includes('data-tool="measure"')&&combined.includes('data-tool="fib"')&&combined.includes('data-tool="channel"')&&combined.includes('tools-open')&&combined.includes('preserveAspectRatio="none"'));assert.ok(combined.includes('drawing-layer')&&combined.includes('data-tool="rect"')&&combined.includes('data-tool="emoji"')&&combined.includes('undo-draw'));new Function(adminClient());
 console.log('PASS: 36 variants, mixed cart total, shipping, invalid carts, payment verification, hosted checkout patch. No Stripe network call.');
 process.exit(0);
}
const key=process.env.STRIPE_SECRET_KEY||'';
const secret=process.env.COOKIE_SIGNING_SECRET||'';
const origin=process.env.STORE_ORIGIN||process.env.RENDER_EXTERNAL_URL||'';
const configured=()=>/^(sk|rk)_test_/.test(key)&&secret.length>=32&&origin.startsWith('https://')&&process.env.TEST_TAX_MODE==='off';
const sign=s=>createHmac('sha256',secret).update(s).digest('hex');
function guest(req,res){
 const v=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('eternals_test_guest='))?.split('=')[1]||'';
 const [id,mac]=v.split('.');
 if(uuid.test(id||'')&&/^[0-9a-f]{64}$/.test(mac||'')&&timingSafeEqual(Buffer.from(mac),Buffer.from(sign(id))))return id;
 const fresh=randomUUID();res.setHeader('Set-Cookie','eternals_test_guest='+fresh+'.'+sign(fresh)+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400');return fresh;
}
// Bounded process-local rate limit; does not affect Stripe webhook retries.
function checkoutLimiter(){
 const windows=new Map();let globalStart=0,globalCount=0;
 return (guestId,path,now=Date.now())=>{
  if(now-globalStart>=60000){windows.clear();globalStart=now;globalCount=0;}
  if(globalCount>=120)return false;
  const k=guestId+'|'+path,n=windows.get(k)||0,limit=path==='/api/checkout'?12:30;
  if(n>=limit)return false;
  globalCount++;windows.set(k,n+1);return true;
 };
}
const allowCheckoutRequest=checkoutLimiter();
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){let s='';for await(const c of req){s+=c;if(s.length>20000)throw Error('Request too large');}return JSON.parse(s);}
async function stripe(path,method='GET',params,idempotency){
 const headers={Authorization:'Bearer '+key,'Stripe-Version':'2025-02-24.acacia'};
 if(params)headers['Content-Type']='application/x-www-form-urlencoded';
 if(idempotency)headers['Idempotency-Key']=idempotency;
 const r=await fetch('https://api.stripe.com/v1/'+path,{method,headers,body:params,signal:AbortSignal.timeout(20000)});
 const s=await r.json();if(!r.ok)throw Error('Stripe rejected the test request');return s;
}
// Stripe's signature covers the original, unmodified body.
function validSignature(raw,header,wh,now=Math.floor(Date.now()/1000)){
 if(!wh||typeof header!=='string')return false;
 const parts=header.split(',').map(s=>s.trim().split('='));
 const t=Number(parts.find(x=>x[0]==='t')?.[1]);
 if(!Number.isInteger(t)||Math.abs(now-t)>300)return false;
 const expected=createHmac('sha256',wh).update(String(t)+'.').update(raw).digest('hex');
 return parts.some(([k,v])=>k==='v1'&&/^[a-f0-9]{64}$/i.test(v||'')&&timingSafeEqual(Buffer.from(v,'hex'),Buffer.from(expected,'hex')));
}
async function rawBody(req){
 const chunks=[];let n=0;
 for await(const chunk of req){n+=chunk.length;if(n>1024*1024)throw Error('Webhook too large');chunks.push(chunk);}
 return Buffer.concat(chunks);
}
function orderEmail(s,items,base,to,from,simulated=false){
 if(!isPaid(s,s?.metadata?.guest)||!/^cs_test_[A-Za-z0-9]+$/.test(s.id||''))throw Error('Payment not verified');
 const raw=items.map(i=>({id:i.price?.product?.metadata?.variant,size:i.price?.product?.metadata?.size,qty:i.quantity}));
 const cart=validate(raw);
 if(cart.total!==s.amount_total||items.some((x,i)=>x.amount_total!==cart.lines[i].price*cart.lines[i].qty))throw Error('Order amounts do not match');
 const customer=s.customer_details||{},shipping=s.collected_information?.shipping_details||s.shipping_details||{},a=shipping.address;
 if(!a?.line1||!a?.postal_code||!shipping.name)throw Error('Missing shipping details');
 const e=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
 const money=n=>'USD $'+(n/100).toFixed(2);
 const address=[shipping.name,a.line1,a.line2,[a.city,a.state,a.postal_code].filter(Boolean).join(', '),a.country].filter(Boolean);
 const status=simulated?'SIMULATED ORDER · NO PAYMENT':'PAYMENT CONFIRMED · SANDBOX';
 const lines=['ETERNALS — DIVINE ORIGIN',status,'TEST ONLY — DO NOT FULFILL','Order: '+s.id,'','Customer: '+(customer.name||shipping.name),'Email: '+(customer.email||'Not supplied'),'Phone: '+(customer.phone||'Not supplied'),'','Shipping address',...address,'','ORDER ITEMS'];
 const attachments=[{filename:'ED-logo.png',content:'iVBORw0KGgoAAAANSUhEUgAAAMAAAADAAQMAAABoEv5EAAAABlBMVEVCHw7////lJkPaAAAB1klEQVR42u2XPW7cMBCF33AX4QI24A2QAIbhHx3BBwiiDXKRPQpLly59DN/AqgwXLmyfQAFSuNxiC8nQ6qWQtEuKGqR1QVWSPrwhOTNvAAox/RgkkEACCSTwicAfERGRhQeEALCbAwBsNVbMYEm6IBZJks6S3Fgenn7xFQAca7syTQwyABCnnWOlgUwDSw0sNNBqYK4BM/lei4jIBLBhNE9dImexc2F2S0tWyNniKszuEEXcu1Lz9UcMDACcUlHMhxSbqGvKaSDYTJwDAFwVgaKrYqO1aBsBF5Q3Uiw5BswCpRnHXkShtuHuDuA2rPt8X1j8/J/VygBYbgCIOBOVtrlEieZkKK7xgtosn/1Fn17jJfzrrDi4ys/V0zkAicGvTPHHhXaOISfVGLysFcXvbBrsjtw02F4ri78WgUUP4FGZcLxTwMdaAXW/p8gGb6PBsQfPynjlvQLa1b7vsgB8d4ribDznBvBt+N2EivLH2Cc9EDe0exUqHnzf+p0I6YYMWc78IVODDjeIh35fo5xkYX1FTpJN4LXIH8UyWLxT5CQ7dTDh+joV06FaUTy4/aKATTwAurxm1zF4B1BLgWi7DgBOhi/ZX37qhd9WkHQrSiCBBBL45OAfyePhq9+GKhIAAAAASUVORK5CYII=',content_type:'image/png',content_id:'ed-brand-logo'}],seen=new Map();let bytes=545;
 const blocks=[];
 for(const l of cart.lines){
  lines.push(l.qty+' × '+l.name+' | '+l.color+' | '+l.size+' | '+money(l.price*l.qty));
  const photos=productPhotos.get(l.id)||[];
  const images=photos.map((p,i)=>{
   let cid=seen.get(p);
   if(!cid){
    const buf=readFileSync(resolve(root,p));
    if(bytes+buf.length<=8*1024*1024){
     bytes+=buf.length;cid='eternals-'+(attachments.length+1);
     seen.set(p,cid);attachments.push({filename:l.id+'-view-'+(i+1)+'.webp',content:buf.toString('base64'),content_type:'image/webp',content_id:cid});
    }
   }
   const url=base+'/'+p;
   const source=cid?'cid:'+cid:url;
   return '<td width="'+Math.floor(100/photos.length)+'%" valign="top" style="padding:3px"><img src="'+e(source)+'" alt="'+e(l.name+' view '+(i+1))+'" width="160" style="display:block;width:100%;max-width:160px;height:auto;border:0;border-radius:4px"><p style="font-size:10px;color:#796a5a;text-align:center;margin:5px 0 0">VIEW '+(i+1)+'</p></td>';
  }).join('');
  blocks.push('<tr><td style="padding:18px 0;border-bottom:1px solid #e2d9cb"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td><p style="margin:0 0 4px;font-family:Georgia,serif;font-size:21px;color:#38291e">'+e(l.name)+'</p><p style="margin:0;font-size:13px;color:#655547">'+e(l.color)+' &nbsp;·&nbsp; Size '+e(l.size)+' &nbsp;·&nbsp; Qty '+l.qty+'</p></td><td align="right" valign="top" style="font-size:17px;font-weight:bold;white-space:nowrap">'+e(money(l.price*l.qty))+'</td></tr><tr><td colspan="2" style="padding-top:12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>'+images+'</tr></table></td></tr></table></td></tr>');
 }
 lines.push('','Subtotal: '+money(cart.subtotal),'Shipping: '+money(500),'Tax: '+money(0),(simulated?'Example total: ':'PAID (test): ')+money(cart.total),'','Original product views are embedded where supported. Separate print-ready artwork is not yet available.');
 const row=(label,value,bold=false)=>'<tr><td style="padding:7px 0;'+(bold?'font-weight:bold;':'')+'">'+e(label)+'</td><td align="right" style="padding:7px 0;'+(bold?'font-weight:bold;':'')+'">'+e(value)+'</td></tr>';
 const heading=t=>'<p style="font-size:10px;letter-spacing:2px;font-weight:bold;color:#796a5a;margin:0 0 12px">'+e(t)+'</p>';
 const html='<!doctype html><html lang="en"><body style="margin:0;padding:0;background:#eae3d8;color:#38291e;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eae3d8"><tr><td align="center" style="padding:16px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#faf7f0;border:1px solid #ded3c2"><tr><td align="center" bgcolor="#ffffff" style="padding:14px 12px;border-bottom:1px solid #ded3c2"><img src="cid:ed-brand-logo" width="112" height="112" alt="ED" style="display:block;border:0;margin:0 auto"></td></tr><tr><td style="padding:24px 18px;color:#38291e">'+heading('ORDER NOTIFICATION')+'<p style="margin:0;font-size:12px;font-weight:bold;color:#78634a">'+e(status)+'</p><p style="font:36px Georgia,serif;margin:10px 0 6px">'+e(money(cart.total))+'</p><p style="font-size:11px;color:#796a5a;overflow-wrap:anywhere;margin:0">Order '+e(s.id)+'</p><p style="font-size:12px;background:#eee5d7;padding:10px;margin:16px 0 0">TEST ONLY — DO NOT FULFILL</p></td></tr><tr><td style="padding:8px 18px 18px">'+heading('01 / PURCHASED ITEMS')+'<table role="presentation" width="100%" cellspacing="0" cellpadding="0">'+blocks.join('')+'</table></td></tr><tr><td style="padding:0 18px 20px">'+heading('02 / CUSTOMER & SHIPPING')+'<table role="presentation" width="100%" bgcolor="#f0e9dd" cellspacing="0" cellpadding="0"><tr><td style="padding:16px;line-height:1.65;font-size:14px"><strong>'+e(customer.name||shipping.name)+'</strong><br>'+e(customer.email||'Not supplied')+'<br>'+e(customer.phone||'Not supplied')+'<p style="font-size:10px;letter-spacing:1.5px;color:#796a5a;font-weight:bold;margin:18px 0 5px">SHIP TO</p>'+address.map(e).join('<br>')+'</td></tr></table></td></tr><tr><td style="padding:0 18px 24px">'+heading('03 / ORDER TOTAL')+'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px">'+row('Subtotal',money(cart.subtotal))+row('Shipping',money(500))+row('Tax',money(0))+'<tr><td colspan="2" style="border-top:1px solid #cbbda8;padding:3px 0"></td></tr>'+row(simulated?'Example total':'Total paid (test)',money(cart.total),true)+'</table><p style="font-size:11px;line-height:1.5;color:#796a5a;margin:18px 0 0">Product photos are included at their original resolution where attachment limits allow. Separate print-ready designs are not included.</p></td></tr><tr><td align="center" bgcolor="#38291e" style="padding:17px;color:#f8f1e6;font-size:10px;letter-spacing:2px">ETERNALS / DIVINE ORIGIN</td></tr></table></td></tr></table></body></html>';
 return {from,to:[to],subject:(simulated?'[SIMULATED ORDER] ':'[TEST PAID ORDER] ')+'ETERNALS — '+money(cart.total),text:lines.join('\n'),html,attachments};
}
function customerConfirmation(s,items,base,to,from){
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to||''))throw Error('Missing customer email');
 const validated=orderEmail(s,items,base,to,from);
 const cart=validate(items.map(i=>({id:i.price?.product?.metadata?.variant,size:i.price?.product?.metadata?.size,qty:i.quantity})));
 const shipping=s.collected_information?.shipping_details||s.shipping_details;
 const a=shipping.address;
 const e=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
 const money=n=>'$'+(n/100).toFixed(2);
 const order=s.id.slice(-12).toUpperCase();
 const address=[shipping.name,a.line1,a.line2,[a.city,a.state,a.postal_code].filter(Boolean).join(', '),a.country].filter(Boolean);
 const attachments=validated.attachments.filter(x=>x.content_id==='ed-brand-logo');
 const blocks=cart.lines.map(l=>{
  const img=productPhotos.get(l.id)?.[0];
  const existing=validated.attachments.find(x=>x.filename===l.id+'-view-1.webp');
  if(existing&&!attachments.some(x=>x.content_id===existing.content_id))attachments.push(existing);
  const src=existing?'cid:'+existing.content_id:(img?base+'/'+img:'');
  return '<tr><td style="border-bottom:1px solid #e2d9cb;padding:16px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>'+(src?'<td width="90" valign="top"><img width="80" src="'+e(src)+'" alt="'+e(l.name)+'" style="width:80px;height:auto;display:block;border-radius:4px"></td>':'')+'<td valign="middle" style="padding:0 8px"><strong style="font-size:15px">'+l.qty+' × '+e(l.name)+'</strong><br><span style="font-size:12px;color:#796a5a">'+e(l.color)+' · Size '+e(l.size)+'</span></td><td align="right" valign="middle" style="font-weight:bold;font-size:15px;white-space:nowrap">'+money(l.price*l.qty)+'</td></tr></table></td></tr>';
 }).join('');
 const row=(name,value)=>'<tr><td style="padding:6px 0">'+e(name)+'</td><td align="right">'+e(value)+'</td></tr>';
 const text=['ETERNALS — DIVINE ORIGIN','Thank you for your order!','SANDBOX TEST — no real charge or shipment.','Order #'+order,'',...cart.lines.map(l=>l.qty+' × '+l.name+' | '+l.color+' | Size '+l.size+' | '+money(l.price*l.qty)),'','Subtotal: '+money(cart.subtotal),'Shipping: '+money(500),'Tax: '+money(0),'Total (test): '+money(cart.total),'','Ship to:',...address,'','Thank you for choosing ETERNALS.'].join('\n');
 const html='<!doctype html><html lang="en"><body style="margin:0;background:#eae3d8;font-family:Arial,sans-serif;color:#38291e"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eae3d8"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#faf7f0;border:1px solid #ded3c2"><tr><td align="center" bgcolor="#ffffff" style="padding:18px"><img src="cid:ed-brand-logo" width="96" height="96" alt="ED" style="display:block;border:0"><p style="font-size:11px;letter-spacing:3px;margin:8px 0">ETERNALS DIVINE ORIGIN</p></td></tr><tr><td align="center" style="padding:26px 20px"><p style="font-size:10px;letter-spacing:2px;color:#796a5a;margin:0">ORDER CONFIRMATION</p><h1 style="font:30px Georgia,serif;margin:12px 0">Thank you for your order.</h1><p style="font-size:14px;line-height:1.6;margin:0">We appreciate you choosing ETERNALS.<br>Your test order has been confirmed.</p><p style="font-size:12px;background:#eee5d7;padding:9px">SANDBOX TEST — no real charge or shipment.</p><p style="font-size:12px;color:#796a5a">Order #'+e(order)+'</p></td></tr><tr><td style="padding:0 20px 20px"><p style="font-size:11px;letter-spacing:2px;color:#796a5a;font-weight:bold">YOUR ORDER</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0">'+blocks+'</table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;margin-top:15px">'+row('Subtotal',money(cart.subtotal))+row('Shipping',money(500))+row('Tax',money(0))+'<tr><td colspan="2" style="border-top:1px solid #cbbda8"></td></tr><tr><td style="padding:12px 0;font-weight:bold">Total (test)</td><td align="right" style="font:bold 22px Georgia,serif">'+money(cart.total)+'</td></tr></table></td></tr><tr><td style="padding:0 20px 25px"><p style="font-size:11px;letter-spacing:2px;color:#796a5a;font-weight:bold">SHIPPING ADDRESS</p><p style="background:#f0e9dd;padding:15px;font-size:14px;line-height:1.6;margin:0">'+address.map(e).join('<br>')+'</p></td></tr><tr><td align="center" bgcolor="#38291e" style="padding:22px;color:#f8f1e6;font-size:12px">Thank you for choosing ETERNALS.<br><span style="font-size:10px;letter-spacing:2px">DIVINE ORIGIN</span></td></tr></table></td></tr></table></body></html>';
 return {from,to:[to],subject:'[TEST] ETERNALS — Order confirmation #'+order,text,html,attachments};
}

const webhookSecret=[process.env.STRIPE_WEBHOOK_SECRET,process.env.STRIPE_WEBHOOK,process.env.STRIPE_REAL].map(v=>(v||'').trim()).find(v=>v.startsWith('whsec_'))||'';
const emailKey=process.env.RESEND_API_KEY||'';
const emailTo=process.env.ORDER_EMAIL_TO||'';
const emailFrom=process.env.ORDER_EMAIL_FROM||'';
const notificationsReady=()=>webhookSecret.startsWith('whsec_')&&emailKey.startsWith('re_')&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailTo)&&!!emailFrom;
async function notifyPaidOrder(id){
 const s=await stripe('checkout/sessions/'+encodeURIComponent(id));
 // This Stripe account is shared with another store; never send their order data.
 if(s.livemode!==false||s.metadata?.store!=='eternals-test')return;
 if(!isPaid(s,s.metadata.guest))return;
 if(s.metadata.order_email_sent&&(!s.metadata.customer_confirmation||s.metadata.customer_email_sent))return;
 if(!notificationsReady())throw Error('Order notifications not configured');
 const listing=await stripe('checkout/sessions/'+encodeURIComponent(id)+'/line_items?limit=100&expand%5B%5D=data.price.product');
 if(listing.has_more)throw Error('Order item list truncated');
 if(!s.metadata.order_email_sent){
  const payload=orderEmail(s,listing.data,origin,emailTo,emailFrom);
  const sent=await sendOrderMessage(payload,'eternals-test-order/'+id);
  await stripe('checkout/sessions/'+encodeURIComponent(id),'POST',new URLSearchParams({'metadata[order_email_sent]':sent}),'eternals-email-mark-'+id);
 }
 if(s.metadata.customer_confirmation==='v1'&&!s.metadata.customer_email_sent){
  const buyer=s.customer_details?.email||'';
  const configuredSender=(process.env.CUSTOMER_EMAIL_FROM||'').trim();
  const sender=configuredSender||emailFrom;
  const sameInbox=buyer.toLowerCase()===emailTo.toLowerCase();
  // Resend's shared test sender can only deliver to the account's own inbox.
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(buyer)||(!sameInbox&&(!configuredSender||/@resend\.dev\b/i.test(configuredSender)))){
   console.log('CUSTOMER_CONFIRMATION: skipped; sandbox recipient or verified sender not eligible');return;
  }
  const receipt=customerConfirmation(s,listing.data,origin,buyer,sender);
  const sent=await sendOrderMessage(receipt,'eternals-test-customer/'+id);
  await stripe('checkout/sessions/'+encodeURIComponent(id),'POST',new URLSearchParams({'metadata[customer_email_sent]':sent}),'eternals-customer-mark-'+id);
  console.log('CUSTOMER_CONFIRMATION: accepted and marked sent');
 }
}
async function sendOrderMessage(payload,idempotency){
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+emailKey,'Content-Type':'application/json','Idempotency-Key':idempotency},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
 const result=await response.json();
 if(!response.ok||!result.id)throw Error('Email provider rejected order notification');
 return result.id;

}

function adminEscape(v){return String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function adminAuth(header,password){
 if(typeof password!=='string'||password.length<20||typeof header!=='string'||header.length>2048||!header.startsWith('Basic '))return false;
 let credentials;try{credentials=Buffer.from(header.slice(6),'base64').toString('utf8');}catch{return false;}
 const digest=v=>createHmac('sha256','eternals-admin-auth-v1').update(v).digest();
 return timingSafeEqual(digest(credentials),digest('owner:'+password));
}
function adminOrder(s){return /^cs_test_[A-Za-z0-9]+$/.test(s?.id||'')&&s?.metadata?.store==='eternals-test'&&typeof s.metadata.guest==='string'&&isPaid(s,s.metadata.guest);}
function adminMoney(n){return '$'+(n/100).toFixed(2);}
function adminUnitCost(id){return /-tee(?:-color-\d+)?$/.test(id)?4000:/-(?:hoodie|pants)(?:-color-\d+)?$/.test(id)?8000:null;}
function adminEstimate(s,items){
 if(!Array.isArray(items)||!items.length)return null;
 let cost=0,units=0,merch=0;const products=[];
 for(const i of items){const id=i.price?.product?.metadata?.variant||'',unit=adminUnitCost(id),q=i.quantity,a=i.amount_total;
 if(unit===null||!Number.isSafeInteger(q)||q<1||!Number.isSafeInteger(a)||a<0)return null;
 cost+=unit*q;units+=q;merch+=a;products.push({name:catalog.get(id)?.name||id,units:q,revenue:a,cost:unit*q});}
 if(merch>s.amount_total)return null;
 return {cost,units,merch,shipping:s.amount_total-merch,margin:merch-cost,products};
}
function adminMetric(label,value,note,loss=false){return '<div class="metric"><small>'+adminEscape(label)+'</small><strong class="'+(loss?'loss':'')+'">'+adminEscape(value)+'</strong><small>'+adminEscape(note)+'</small></div>';}
function chartToolbar(){
 const tools=[['cursor','✛','Crosshair'],['line','╱','Trend line'],['horizontal','━','Horizontal line'],['vertical','┃','Vertical line'],['arrow','↗','Arrow'],['rect','▭','Rectangle'],['ellipse','◯','Ellipse'],['brush','✎','Freehand'],['emoji','★','Emoji marker'],['channel','∥','Parallel channel'],['measure','↔','Measure'],['fib','≋','Fibonacci levels'],['text','T','Text label'],['ray','⟶','Ray'],['highlight','▧','Highlight']];
 return '<div class="drawing-toolbar" role="group" aria-label="Chart drawing tools">'+tools.map(([id,icon,label])=>'<button type="button" class="draw-tool'+(id==='cursor'?' active':'')+'" data-tool="'+id+'" title="'+label+'" aria-label="'+label+'" aria-pressed="'+(id==='cursor')+'">'+icon+'<span>'+label+'</span></button>').join('')+'<div class="tool-divider"></div><button type="button" class="undo-draw" aria-label="Undo drawing" title="Undo">↶<span>Undo</span></button><button type="button" class="clear-draw" aria-label="Clear drawings" title="Clear all">⌫<span>Clear</span></button></div>';
}
function elegantPath(points){
 if(!points.length)return '';
 return 'M'+points[0].join(' ')+points.slice(1).map((p,i)=>{const a=points[i],mid=((Number(a[0])+Number(p[0]))/2).toFixed(2);return ' C'+mid+' '+a[1]+' '+mid+' '+p[1]+' '+p.join(' ');}).join('');
}
function adminChart(days,field,format,compare=false){
 const e=adminEscape,W=640,H=320,left=76,right=620,top=24,bottom=278;
 const vals=days.map(d=>d[field]),second=compare?days.map(d=>d.margin):[],third=compare?days.map(d=>d.cost):[],lo=Math.min(0,...vals,...second,...third),hi=Math.max(field==='orders'?1:100,...vals,...second,...third),span=hi-lo||1;
 const x=i=>left+(right-left)*i/Math.max(1,days.length-1),y=v=>bottom-(v-lo)/span*(bottom-top);
 const points=vals.map((v,i)=>[x(i).toFixed(2),y(v).toFixed(2)]),other=second.map((v,i)=>[x(i).toFixed(2),y(v).toFixed(2)]),costPoints=third.map((v,i)=>[x(i).toFixed(2),y(v).toFixed(2)]);
 const path=elegantPath;
 const line=path(points),zero=y(0).toFixed(2),area=line+' L'+points[points.length-1][0]+' '+zero+' L'+left+' '+zero+' Z';
 const ticks=Array.from({length:5},(_,i)=>lo+span*i/4).map(v=>'<line x1="'+left+'" x2="'+right+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#303741" stroke-dasharray="2 6"/><text x="'+(left-8)+'" y="'+(y(v)+4)+'" text-anchor="end" fill="#a9afb9" font-size="12">'+e(format(Math.round(v)))+'</text>').join('');
 const labels=days.map((d,i)=>i===0||i===days.length-1||i%Math.ceil(days.length/4)===0?'<text x="'+x(i)+'" y="307" text-anchor="'+(i===0?'start':i===days.length-1?'end':'middle')+'" fill="#a9afb9" font-size="13">'+e(d.day.slice(5))+'</text>':'').join('');
 const data=JSON.stringify(days.map((d,i)=>({day:d.day,value:format(d[field]),x:Number(points[i][0]),y:Number(points[i][1]),...(compare?{value2:format(d.margin),y2:Number(other[i][1]),value3:format(d.cost),y3:Number(costPoints[i][1])}:{})})));
 const stroke=field==='orders'?'#a5b4fc':field==='margin'?'#38df9b':'#55a7ff',green='#38df9b',red='#ff6477',cls=lo<0?' negative':'';
 const last=days.length-1;const chartId='fill-'+field;
 return '<div class="interactive-chart tools-open'+cls+'" data-min="'+lo+'" data-max="'+hi+'" data-points="'+e(data)+'" data-field="'+e(field)+'"><div class="chart-readout"><div class="chart-date-row"><span class="chart-date">'+e(days[last].day)+'</span><small>Selected day · UTC</small></div><div class="chart-values"><div><small class="legend-blue">'+(field==='orders'?'Orders':'Gross payments')+'</small><strong class="chart-number">'+e(format(vals[last]))+'</strong></div>'+(compare?'<div><small class="legend-green">Est. product margin</small><strong class="chart-number2">'+e(format(second[last]))+'</strong></div><div><small class="legend-red">Est. product costs</small><strong class="chart-number3">'+e(format(third[last]))+'</strong></div>':'')+'</div></div><div class="chart-actions"><button type="button" class="toggle-tools" aria-expanded="true">✕ Hide drawing tools</button><button type="button" class="expand-chart" aria-pressed="false">⛶ Expand chart</button></div><div class="chart-workspace">'+chartToolbar()+'<div class="chart-canvas"><div class="chart-tooltip" hidden><span class="tip-date"></span><div class="tip-values"></div></div><svg class="trend-svg" preserveAspectRatio="none" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+e(compare?'Gross payments, estimated product margin and product costs by day':field+' daily history')+'"><defs><linearGradient id="fill-'+field+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="'+stroke+'" stop-opacity=".15"/><stop offset="100%" stop-color="'+stroke+'" stop-opacity=".015"/></linearGradient><filter id="glow-'+field+'" x="-25%" y="-50%" width="150%" height="200%"><feGaussianBlur stdDeviation="3"/></filter></defs>'+ticks+'<path d="'+area+'" fill="url(#fill-'+field+')"/><line x1="'+left+'" x2="'+right+'" y1="'+zero+'" y2="'+zero+'" stroke="#616b79" stroke-dasharray="3 5"/><path d="'+line+'" fill="none" stroke="'+stroke+'" stroke-width="6" opacity=".24" filter="url(#glow-'+field+')"/><path d="'+line+'" fill="none" stroke="'+stroke+'" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>'+(compare?'<path d="'+path(other)+'" fill="none" stroke="'+green+'" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="8 3"/><path d="'+path(costPoints)+'" fill="none" stroke="'+red+'" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="2 4"/>':'')+points.map((p,i)=>vals[i]!==0?'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="3.5" fill="'+stroke+'"/>':'').join('')+other.map((p,i)=>second[i]!==0?'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="3.5" fill="'+green+'"/>':'').join('')+labels+'<g class="cursor" visibility="hidden"><line x1="0" x2="0" y1="'+top+'" y2="'+bottom+'" stroke="#aab0bd" stroke-dasharray="4 4"/><circle class="dot1" cx="0" cy="0" r="5" stroke="#fff" stroke-width="1.5" fill="'+stroke+'"/>'+(compare?'<circle class="dot2" cx="0" cy="0" r="5" stroke="#fff" stroke-width="1.5" fill="'+green+'"/><circle class="dot3" cx="0" cy="0" r="5" stroke="#fff" stroke-width="1.5" fill="'+red+'"/>':'')+'</g><g class="drawing-layer" pointer-events="none"></g></svg><input class="chart-scrub" type="range" min="0" max="'+last+'" value="'+last+'" aria-label="Explore chart by date"></div></div><div class="drawing-options"><label>Ink <select class="ink-color" aria-label="Drawing color"><option value="#f2c879">Gold</option><option value="#55a7ff">Blue</option><option value="#38df9b">Green</option><option value="#ff6477">Red</option><option value="#e8edf5">Silver</option></select></label><label>Stroke <select class="ink-width" aria-label="Stroke width"><option value="1.5">Thin</option><option value="2.5" selected>Normal</option><option value="4">Bold</option></select></label><label>Label <input class="text-choice" aria-label="Text annotation" maxlength="40" placeholder="Add note"></label><label>Marker <select class="emoji-choice" aria-label="Emoji marker"><option>🚀</option><option>💰</option><option>🔥</option><option>📈</option><option>📉</option><option>⭐</option><option>⚠️</option><option>✅</option><option>🎯</option><option>💎</option><option>📦</option></select></label></div><p class="draw-hint" aria-live="polite">Crosshair · drag to inspect actual daily values.</p><small class="annotation-note">Drawings are temporary, separate from your sales data. Auto-refresh pauses while annotations are on screen.</small></div>';
}
function adminRefreshSeconds(){const n=Number(process.env.ADMIN_REFRESH_SECONDS||60);return Number.isInteger(n)&&n>=30&&n<=300?n:60;}
function adminClient(){return String.raw`
(()=>{
 if(!document.querySelector('#owner-page'))return;
 let lastInteraction=0,busy=false,checking=false,lastRevision=null,pending=false;
 const status=()=>document.querySelector('#live-status'),ns='http://www.w3.org/2000/svg';
 const instructions={cursor:'Crosshair · drag to inspect actual daily values.',line:'Trend line · drag from start to end.',horizontal:'Horizontal level · tap a price level.',vertical:'Vertical marker · tap a date.',arrow:'Arrow · drag in the direction to highlight.',rect:'Rectangle · drag to highlight a region.',ellipse:'Ellipse · drag to circle a region.',brush:'Freehand · draw with your finger or mouse.',emoji:'Emoji · tap to place the selected marker.',channel:'Parallel channel · drag a center line; guides appear on both sides.',measure:'Measure · drag between two points to see value and day differences.',fib:'Fibonacci · drag between two points to mark retracement levels.',text:'Text · enter a label below, then tap the plot.',ray:'Ray · drag to set a direction; the line extends to the plot edge.',highlight:'Highlight · drag over a region of interest.'};
 const activeDrawing=()=>Array.from(document.querySelectorAll('.interactive-chart')).some(c=>c.dataset.mode!=='cursor'||c.dataset.drawing==='yes'||c.querySelector('.drawing-layer')?.childElementCount||c.classList.contains('expanded'));
 function init(){
 document.querySelectorAll('.interactive-chart').forEach(chart=>{
  chart.dataset.mode='cursor';
  const pts=JSON.parse(chart.dataset.points),svg=chart.querySelector('svg'),slider=chart.querySelector('.chart-scrub'),cursor=svg.querySelector('.cursor'),layer=svg.querySelector('.drawing-layer'),ink=chart.querySelector('.ink-color'),emoji=chart.querySelector('.emoji-choice'),hint=chart.querySelector('.draw-hint'),expand=chart.querySelector('.expand-chart');
  let mode='cursor',start=null,current=null,pointer=null,free=[];
  const touch=()=>{lastInteraction=Date.now();};
  const el=(name,attrs)=>{const n=document.createElementNS(ns,name);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
  const tooltip=chart.querySelector('.chart-tooltip'),toolsButton=chart.querySelector('.toggle-tools');const show=i=>{i=Math.max(0,Math.min(pts.length-1,Math.round(i)));const p=pts[i];slider.value=i;chart.querySelector('.chart-date').textContent=p.day;chart.querySelector('.chart-number').textContent=p.value;cursor.setAttribute('visibility','visible');const l=cursor.querySelector('line');l.setAttribute('x1',p.x);l.setAttribute('x2',p.x);for(const [n,y,v] of [[1,p.y,p.value],[2,p.y2,p.value2],[3,p.y3,p.value3]]){const dot=cursor.querySelector('.dot'+n);if(dot){dot.setAttribute('cx',p.x);dot.setAttribute('cy',y);}const t=chart.querySelector('.chart-number'+(n===1?'':n));if(t)t.textContent=v;}if(tooltip){tooltip.hidden=false;tooltip.querySelector('.tip-date').textContent=p.day+' · UTC';const rows=[[chart.dataset.field==='orders'?'Orders':'Payments',p.value,'#55a7ff'],['Est. margin',p.value2,'#38df9b'],['Est. costs',p.value3,'#ff6477']];const container=tooltip.querySelector('.tip-values');container.replaceChildren();for(const [label,val,color] of rows){if(val===undefined)continue;const row=document.createElement('div'),name=document.createElement('span'),amount=document.createElement('strong');name.textContent=label;amount.textContent=val;amount.style.color=color;row.append(name,amount);container.append(row);}tooltip.classList.toggle('tip-left',p.x>350);}};
  const point=ev=>{let x,y;const matrix=svg.getScreenCTM();if(matrix){const p=svg.createSVGPoint();p.x=ev.clientX;p.y=ev.clientY;const q=p.matrixTransform(matrix.inverse());x=q.x;y=q.y;}else{const r=svg.getBoundingClientRect();x=(ev.clientX-r.left)*640/r.width;y=(ev.clientY-r.top)*320/r.height;}return {x:Math.max(76,Math.min(620,x)),y:Math.max(24,Math.min(278,y))};};
  const select=p=>show((p.x-76)/544*(pts.length-1));
  const render=(a,b)=>{
   current.replaceChildren();const color=ink.value,base={stroke:color,'stroke-width':Number(chart.querySelector('.ink-width').value)||2.5,fill:'none','stroke-linecap':'round','stroke-linejoin':'round'};
   const line=(x1,y1,x2,y2)=>current.append(el('line',{...base,x1,y1,x2,y2}));
   if(mode==='line'||mode==='arrow'){line(a.x,a.y,b.x,b.y);if(mode==='arrow'){const ang=Math.atan2(b.y-a.y,b.x-a.x);if(Math.hypot(b.x-a.x,b.y-a.y)>3){line(b.x,b.y,b.x-12*Math.cos(ang-.48),b.y-12*Math.sin(ang-.48));line(b.x,b.y,b.x-12*Math.cos(ang+.48),b.y-12*Math.sin(ang+.48));}}}
   else if(mode==='horizontal')line(76,b.y,620,b.y);
   else if(mode==='vertical')line(b.x,24,b.x,278);
   else if(mode==='rect')current.append(el('rect',{...base,x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),fill:color,'fill-opacity':.10}));
   else if(mode==='ellipse')current.append(el('ellipse',{...base,cx:(a.x+b.x)/2,cy:(a.y+b.y)/2,rx:Math.abs(b.x-a.x)/2,ry:Math.abs(b.y-a.y)/2,fill:color,'fill-opacity':.10}));
   else if(mode==='brush')current.append(el('polyline',{...base,points:free.map(p=>p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ')}));
   else if(mode==='channel'){const offset=18;for(const dy of [-offset,0,offset])line(a.x,a.y+dy,b.x,b.y+dy);}
   else if(mode==='highlight')current.append(el('rect',{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),fill:color,'fill-opacity':.19,stroke:'none'}));
   else if(mode==='ray'){const dx=b.x-a.x,dy=b.y-a.y;if(Math.hypot(dx,dy)>1){const ts=[dx>0?(620-a.x)/dx:dx<0?(76-a.x)/dx:Infinity,dy>0?(278-a.y)/dy:dy<0?(24-a.y)/dy:Infinity].filter(t=>t>=0);const t=Math.min(...ts);if(Number.isFinite(t))line(a.x,a.y,a.x+t*dx,a.y+t*dy);}}
   else if(mode==='text'){const t=el('text',{x:b.x,y:b.y,fill:color,'font-size':16,'font-weight':600});t.textContent=chart.querySelector('.text-choice').value.trim().slice(0,40)||'Note';current.append(t);}
   else if(mode==='fib'){for(const ratio of [0,.236,.382,.5,.618,.786,1]){const yy=a.y+(b.y-a.y)*ratio;line(Math.min(a.x,b.x),yy,Math.max(a.x,b.x),yy);const t=el('text',{x:Math.min(590,Math.max(a.x,b.x)+4),y:yy-3,fill:color,'font-size':12});t.textContent=(ratio*100).toFixed(1)+'%';current.append(t);}}
   else if(mode==='measure'){line(a.x,a.y,b.x,b.y);line(a.x,a.y,b.x,a.y);line(b.x,a.y,b.x,b.y);const delta=(a.y-b.y)/254*(Number(chart.dataset.max)-Number(chart.dataset.min)),days=Math.round((b.x-76)/544*(pts.length-1))-Math.round((a.x-76)/544*(pts.length-1));const t=el('text',{x:Math.max(80,Math.min(475,(a.x+b.x)/2)),y:Math.max(38,Math.min(265,(a.y+b.y)/2-9)),fill:color,'font-size':13,'font-weight':600});t.textContent=(delta>=0?'+':'')+(chart.dataset.field==='orders'?delta.toFixed(1):'$'+(delta/100).toFixed(2))+' · '+days+'d';current.append(t);}
   else if(mode==='emoji'){const t=el('text',{x:Math.max(92,Math.min(604,b.x)),y:Math.max(36,Math.min(266,b.y)),'font-size':23,'text-anchor':'middle','dominant-baseline':'central'});t.textContent=emoji.value;current.append(t);}
  };
  const finish=(cancel=false)=>{if(cancel&&current)current.remove();current=null;pointer=null;start=null;free=[];chart.dataset.drawing='no';touch();};
  const choose=m=>{if(!instructions[m])return;finish(true);mode=m;chart.dataset.mode=m;chart.querySelectorAll('.draw-tool').forEach(b=>{const on=b.dataset.tool===m;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});cursor.setAttribute('visibility','hidden');tooltip.hidden=true;hint.textContent=instructions[m];touch();};
  chart.querySelectorAll('.draw-tool').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.tool)));toolsButton.addEventListener('click',()=>{const on=chart.classList.toggle('tools-open');toolsButton.setAttribute('aria-expanded',String(on));toolsButton.textContent=on?'✕ Hide drawing tools':'✎ Drawing tools';if(!on)choose('cursor');touch();});
  emoji.addEventListener('change',()=>choose('emoji'));ink.addEventListener('change',touch);chart.querySelector('.text-choice').addEventListener('change',()=>choose('text'));chart.querySelector('.ink-width').addEventListener('change',touch);
  slider.addEventListener('input',()=>{touch();show(Number(slider.value));});
  svg.addEventListener('pointerdown',ev=>{if(pointer!==null||ev.button>0)return;const p=point(ev);touch();pointer=ev.pointerId;chart.dataset.drawing='yes';if(svg.setPointerCapture)svg.setPointerCapture(pointer);if(mode==='cursor'){select(p);return;}if(layer.childElementCount>=100){hint.textContent='Drawing limit reached. Undo or clear to continue.';finish();return;}start=p;free=[p];current=el('g',{});layer.append(current);render(p,p);if(['horizontal','vertical','emoji','text'].includes(mode))finish();});
  svg.addEventListener('pointermove',ev=>{if(pointer===null){if(mode==='cursor'&&ev.pointerType==='mouse'){touch();select(point(ev));}return;}if(pointer!==ev.pointerId)return;const p=point(ev);touch();if(mode==='cursor')select(p);else if(current){if(mode==='brush'&&free.length<1000)free.push(p);render(start,p);}});
  svg.addEventListener('pointerup',ev=>{if(pointer!==ev.pointerId)return;const p=point(ev);if(current){if(mode==='brush'&&free.length<1000)free.push(p);render(start,p);}finish();});
  ['pointercancel','lostpointercapture'].forEach(n=>svg.addEventListener(n,()=>{if(pointer!==null)finish(true);}));
  chart.querySelector('.undo-draw').addEventListener('click',()=>{finish(true);layer.lastElementChild?.remove();});
  chart.querySelector('.clear-draw').addEventListener('click',()=>{finish(true);layer.replaceChildren();});
  const collapse=()=>{chart.classList.remove('expanded');expand.setAttribute('aria-pressed','false');expand.textContent='⛶ Expand';touch();};
  expand.addEventListener('click',()=>{const on=!chart.classList.contains('expanded');if(on){chart.classList.add('expanded');expand.setAttribute('aria-pressed','true');expand.textContent='✕ Close expanded chart';expand.scrollIntoView({block:'nearest'});}else collapse();touch();});
  svg.addEventListener('pointerleave',()=>{if(pointer===null&&mode==='cursor'){tooltip.hidden=true;cursor.setAttribute('visibility','hidden');}});chart.addEventListener('keydown',e=>{if(e.key==='Escape'){collapse();tooltip.hidden=true;}});
 });
 }
 init();
 const blocked=()=>document.hidden||Date.now()-lastInteraction<12000||document.activeElement?.matches('input,button,select,summary')||activeDrawing()||!!document.querySelector('details[open]');
 async function refresh(){
  if(busy)return;if(blocked()){if(pending&&status())status().textContent='Update pending · finish chart editing to sync';return;}busy=true;
  try{const r=await fetch(location.pathname+location.search,{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error('refresh');const doc=new DOMParser().parseFromString(await r.text(),'text/html');const ids=['owner-page'];if(!ids.every(id=>doc.getElementById(id)&&document.getElementById(id)))throw Error('incomplete');if(blocked())return;for(const id of ids)document.getElementById(id).replaceWith(document.importNode(doc.getElementById(id),true));init();pending=false;status().textContent='● Synced '+new Date().toLocaleTimeString();}catch{if(status())status().textContent='Refresh unavailable · showing last loaded data';}finally{busy=false;}
 }
 async function checkRevision(){
  if(document.hidden||checking)return;checking=true;
  try{const r=await fetch('/admin/revision',{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error('revision');const data=await r.json();if(typeof data.revision!=='string')throw Error('invalid');if(lastRevision!==null&&lastRevision!==data.revision)pending=true;lastRevision=data.revision;if(pending)await refresh();}catch{}finally{checking=false;}
 }
 checkRevision();setInterval(checkRevision,5000);
 setInterval(refresh,60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkRevision();refresh();}});
 window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
 window.addEventListener('online',()=>{checkRevision();refresh();});
 document.querySelector('#sync-now')?.addEventListener('click',()=>{document.activeElement?.blur();if(activeDrawing()){status().textContent='Clear drawings and choose Crosshair before syncing';return;}lastInteraction=0;refresh();});
})();
`.replace('setInterval(refresh,60000)','setInterval(refresh,'+(adminRefreshSeconds()*1000)+')');}
function adminTab(value){return ['overview','orders','products','analytics','customers','settings'].includes(value)?value:'overview';}
function adminNav(tab,range='30'){
 const entries=[['overview','⌂','Overview'],['orders','▤','Orders'],['products','◇','Products'],['analytics','↗','Analytics'],['customers','◎','Customers'],['settings','⚙','Settings']];
 return '<nav class="owner-tabs" aria-label="Owner pages">'+entries.map(([id,icon,label])=>'<a href="/admin?tab='+id+'&amp;range='+range+'"'+(tab===id?' aria-current="page" class="selected"':'')+'><span aria-hidden="true">'+icon+'</span><b>'+label+'</b></a>').join('')+'</nav>';
}
function adminOverviewChart(days,complete){
 const e=adminEscape,W=640,H=225,l=70,r=620,t=18,b=190;
 const values=days.flatMap(d=>complete?[d.revenue,d.margin,d.cost]:[d.revenue]),min=Math.min(0,...values),max=Math.max(100,...values),span=max-min||1;
 const x=i=>l+(r-l)*i/Math.max(1,days.length-1),y=v=>b-(v-min)/span*(b-t);
 const grid=[0,.5,1].map(p=>{const v=min+span*p;return '<line x1="'+l+'" x2="'+r+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#343945" stroke-dasharray="4 5"/><text x="'+(l-7)+'" y="'+(y(v)+4)+'" text-anchor="end" font-size="11" fill="#a9afb9">'+e(adminMoney(Math.round(v)))+'</text>';}).join('');
 const series=[['revenue','#55a7ff'],...(complete?[['margin','#38df9b'],['cost','#ff6477']]:[])];
 return '<svg class="overview-plot" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Daily gross payments'+(complete?', estimated product margin and costs':'')+'">'+grid+series.map(([key,color])=>'<path d="'+elegantPath(days.map((d,i)=>[x(i).toFixed(2),y(d[key]).toFixed(2)]))+'" stroke="'+color+'" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" fill="none"/>').join('')+'<text x="'+l+'" y="214" fill="#a9afb9" font-size="12">'+e(days[0].day.slice(5))+'</text><text x="'+r+'" y="214" fill="#a9afb9" text-anchor="end" font-size="12">'+e(days[days.length-1].day.slice(5))+'</text></svg>';
}
function adminHeaderPhotos(){return ['archive-tee','emblem-tee','foundation-tee'].map(id=>{const p=productPhotos.get(id)?.[0];return p&&/^images\/[a-f0-9]+\.webp$/.test(p)?'<img src="/'+adminEscape(p)+'" alt="" aria-hidden="true">':'';}).join('');}
function adminHtml(title,content){
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+adminEscape(title)+' | ETERNALS</title><meta name="apple-mobile-web-app-title" content="ETERNALS Owner"><meta name="theme-color" content="#17191e"><style>*{box-sizing:border-box}html{color-scheme:dark}body{margin:0;background:#101113;color:#f1f2f4;font:14px system-ui,sans-serif}header{background:linear-gradient(125deg,#292b30,#17181b);border-bottom:1px solid #3b3e44;padding:28px 20px}header span{font-size:10px;letter-spacing:4px;color:#c1c5cc}header h1{font:34px Georgia,serif;margin:10px 0 0}main{max-width:1180px;margin:auto;padding:22px 16px}a{color:#d7dbe3}a:focus-visible{outline:3px solid #aeb7c6}small{color:#a9adb7}h2{font:24px Georgia,serif;margin:0 0 14px}h3{margin:0 0 8px}.notice{background:#282a30;border:1px solid #42454d;padding:13px;border-radius:10px;font-size:12px;margin-bottom:20px;color:#d6d8de}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px;margin:14px 0 24px}.panel,.metric,.order{background:linear-gradient(150deg,#25272b,#1b1d20);border:1px solid #363940;padding:18px;border-radius:13px;margin-bottom:12px;box-shadow:0 6px 22px #0002}.metric strong{display:block;font:28px Georgia,serif;margin:12px 0;overflow-wrap:anywhere}.loss{color:#f1a9a9}.order{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px}.order p{margin:6px 0;overflow-wrap:anywhere}.action{display:inline-block;background:#e1e3e7;color:#191a1e;padding:12px 16px;border-radius:7px;text-decoration:none;font-weight:600}.tag{background:#32353a;padding:5px 8px;border-radius:5px;font-size:12px}.line{border-bottom:1px solid #393c43;padding:12px 0;display:flex;justify-content:space-between;gap:8px}.muted{color:#adb1ba;line-height:1.6}.foot{padding:18px 0;font-size:12px;color:#adb1ba}.addr{white-space:pre-line;overflow-wrap:anywhere}.nav{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 22px}.nav a{padding:10px 14px;border:1px solid #393c43;background:#202226;border-radius:8px;text-decoration:none}.nav .active{background:#e1e3e7;color:#17181b}.chart-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:14px}.chart{display:flex;gap:6px;align-items:stretch;overflow-x:auto;padding:8px 0}.chart-column{flex:1;min-width:38px;text-align:center;display:flex;flex-direction:column;justify-content:end;gap:6px;font-size:10px}.chart-track{height:115px;background:#303238;border-radius:4px;display:flex;align-items:flex-end}.chart-bar{width:100%;background:linear-gradient(#f3f4f6,#747b88);border-radius:4px}.chart-bar.negative{background:#a96d77}.chart-column small{font-size:10px}.search{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.search input{flex:1;min-width:130px;border:1px solid #484b52;background:#141517;color:#fff;border-radius:7px;padding:12px}.search button{border:0;cursor:pointer}.kicker{font-size:10px;letter-spacing:2px;color:#aeb4bf;text-transform:uppercase}.panel p{overflow-wrap:anywhere}@media(max-width:480px){main{padding:16px 12px}.metric{padding:13px}.metric strong{font-size:25px}.order .action{width:100%;text-align:center}} .analytics-stack{display:grid;gap:12px}.hero-chart{background:radial-gradient(ellipse at 90% 0%,#21324a55,transparent 60%),linear-gradient(145deg,#20242d,#181b20);border-color:#3d4656}.chart-values{display:flex;flex-wrap:wrap;gap:12px 32px}.chart-values>div{display:grid;gap:4px}.chart-number2{font:30px Georgia,serif;color:#38df9b}.legend-blue,.legend-green{display:flex;gap:7px;align-items:center}.legend-blue:before,.legend-green:before{content:"";width:8px;height:8px;border-radius:50%;background:#55a7ff}.legend-green:before{background:#38df9b}.legend-red{display:flex;gap:7px;align-items:center}.legend-red:before{content:"";width:8px;height:8px;border-radius:50%;background:#ff6477}.chart-number3{font:30px Georgia,serif;color:#ff6477}@media(max-width:650px){.chart-number3{font-size:25px}}.chart-note{color:#a9afb9;font-size:12px;line-height:1.6;margin:8px 0 0}.period-control{gap:4px;padding:4px;background:#20232a;border:1px solid #383c45;border-radius:10px;width:fit-content}.period-control a{border:0;background:transparent;padding:8px 12px;font-size:12px}.period-control .active{background:#444b59;color:#fff}.primary-metrics{grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:10px}.compact-details{padding:12px 16px}.compact-details summary{cursor:pointer;color:#c4c9d2;font-size:13px}.compact-details .metrics{margin:12px 0 0}.compact-details .metric{box-shadow:none;padding:10px}.chart-readout .chart-number{color:#55a7ff}@media(max-width:650px){.primary-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.hero-chart{padding:14px}.chart-values{gap:10px 22px}.chart-number2{font-size:25px}.period-control a{padding:8px 10px}} .interactive-chart{min-width:0}.trend-svg{display:block;width:100%;height:auto;touch-action:none;user-select:none;cursor:crosshair}.chart-readout{display:grid;gap:3px;margin:10px 0}.chart-number{font:30px Georgia,serif;color:#f4f5f7}.chart-date{font-size:12px;color:#b4bac4}.chart-scrub{width:100%;accent-color:#b9bfcb}.chart-tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:12px 0;color:#b9bfcb;font-size:12px}.chart-tools button{background:#32353c;color:#fff;border:1px solid #4a4e57;border-radius:5px;padding:6px 10px}.live-status{font-size:12px;color:#a7d5b5;letter-spacing:.3px;margin:12px 0}.kpi-icon{display:block;font-size:18px;margin-bottom:8px;color:#c4c8d1}.panel h2{letter-spacing:-.4px}header{padding:18px 20px;background:#17191e}header h1{font:600 23px system-ui,sans-serif;margin:6px 0 0}main{padding-top:16px}.notice{padding:8px 11px;margin-bottom:12px;font-size:11px}.primary-metrics{margin:8px 0 14px;gap:8px}.primary-metrics .metric{margin:0;padding:12px}.primary-metrics .metric strong{margin:6px 0;font:600 24px system-ui,sans-serif;letter-spacing:-1px}.primary-metrics .metric small:last-child{font-size:10px}.hero-chart h2{font:600 19px system-ui,sans-serif;margin:0 0 8px}.hero-chart .kicker{margin:0 0 8px}.chart-date{font-size:11px}.chart-values{gap:8px 20px}.chart-values strong{font:600 23px system-ui,sans-serif;letter-spacing:-.7px}.chart-workspace{display:flex;align-items:stretch;border:1px solid #343944;background:#14171c;border-radius:8px;overflow:hidden;margin-top:12px}.chart-canvas{flex:1;min-width:0;padding:7px 5px}.drawing-toolbar{width:45px;flex-shrink:0;display:flex;flex-direction:column;gap:2px;padding:5px 3px;background:#1e222a;border-right:1px solid #343944}.drawing-toolbar button{background:transparent;color:#abb5c5;border:1px solid transparent;min-height:29px;font-size:19px;line-height:1;cursor:pointer;border-radius:5px;display:grid;place-items:center;padding:4px}.drawing-toolbar button span{font-size:8px;line-height:1.1;margin-top:2px;white-space:normal}.drawing-toolbar button.active{background:#31425c;color:#73b7ff;border-color:#405c82}.drawing-toolbar button:hover{background:#303744}.tool-divider{height:1px;background:#414753;margin:3px 0}.drawing-options{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}.drawing-options label{display:flex;gap:5px;align-items:center;font-size:11px;color:#b8bfca}.drawing-options select,.drawing-options button{background:#252b35;color:#eef2f8;border:1px solid #3d4552;padding:7px 8px;border-radius:6px;font:inherit;font-size:12px;cursor:pointer}.drawing-options .expand-chart{margin-left:auto}.draw-hint,.annotation-note{font-size:11px;line-height:1.4;color:#a9b3c4}.draw-hint{margin:6px 0;color:#a9c9ec}.interactive-chart.expanded{position:fixed;inset:8px;z-index:100;background:#161a21;border:1px solid #475261;border-radius:12px;padding:14px;overflow:auto;box-shadow:0 0 0 200vmax #000b}.expanded .chart-canvas{max-width:none}.expanded .trend-svg{max-height:65vh}.chart-note{font-size:11px}.period-control{margin:0 0 12px}.live-status{margin:8px 0}.section-head{display:flex;justify-content:space-between;align-items:center;gap:8px}.compact-details{margin-top:10px}.analytics-stack{gap:7px}@media(max-width:650px){.primary-metrics .metric strong{font-size:22px}.chart-workspace{flex-direction:column}.drawing-toolbar{width:100%;display:flex;flex-direction:row;flex-wrap:wrap;border-right:0;border-bottom:1px solid #343944;padding:5px;gap:3px}.drawing-toolbar button{min-width:36px;min-height:36px;font-size:18px;flex:1}.drawing-toolbar button span{font-size:8px}.tool-divider{width:1px;height:auto}.chart-canvas{padding:5px 1px}.drawing-options .expand-chart{margin-left:0}.hero-chart{padding:12px}.chart-values strong{font-size:20px}.chart-values{gap:8px 12px}.chart-readout{margin:8px 0}.trend-svg{min-height:130px}.interactive-chart.expanded .trend-svg{min-height:0}}  .owner-tabs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;background:#191c22;border:1px solid #343944;border-radius:12px;padding:6px;margin:0 0 20px}.owner-tabs a{display:flex;align-items:center;justify-content:center;gap:7px;text-decoration:none;padding:12px 6px;border-radius:7px;color:#aab2bf;font-size:13px;min-width:0}.owner-tabs a span{font-size:20px;line-height:1}.owner-tabs a b{font-weight:500}.owner-tabs a.selected{background:#303847;color:#eef4ff}.owner-tabs a.selected span{color:#70b5ff}.page-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}.page-heading h2{font:600 28px system-ui,sans-serif;margin:3px 0 5px;letter-spacing:-1px}.page-heading p{margin:0;color:#adb5c1;font-size:12px}.sandbox-tag{font-size:10px;letter-spacing:1px;white-space:nowrap}.panel h2{font:600 18px system-ui,sans-serif;margin:0 0 10px}.section-head h2{margin:0}.sub-link{font-size:12px;color:#83baff;text-decoration:none;white-space:nowrap}.overview-plot{display:block;width:100%;height:auto;max-height:250px}.mini-legend{display:flex;gap:16px;flex-wrap:wrap;margin:12px 0;font-size:11px;color:#c2c8d2}.system-row,.catalog-card{display:flex;justify-content:space-between;gap:12px;align-items:center;border-bottom:1px solid #383d46;padding:12px 0;overflow-wrap:anywhere}.system-row:last-child,.catalog-card:last-child{border-bottom:0}.system-row small,.catalog-card small,.order-end small{display:block;margin-top:5px;line-height:1.4}.system-state{font-size:11px;white-space:nowrap}.system-state.ready{color:#7fd9a6}.system-state.pending{color:#c1c5cd}.clean-order{padding:12px 0;border:0;border-bottom:1px solid #383d46;border-radius:0;background:none;box-shadow:none;margin:0}.clean-order .order-end{margin-left:auto;text-align:right}.order-end a{display:block;color:#83baff;font-size:12px;margin-top:5px}.email-meta{font-size:11px;color:#aab3c0;margin:5px 0 12px}.catalog-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:0 22px}.small-note{font-size:11px}.notice{margin-bottom:12px}.owner-tabs a:focus-visible{outline:2px solid #83baff}@media(max-width:650px){.owner-tabs{position:sticky;top:0;z-index:30;gap:1px;padding:5px 2px;margin-bottom:16px;grid-template-columns:repeat(6,minmax(0,1fr));background:#1b1f26f5}.owner-tabs a{flex-direction:column;gap:5px;padding:8px 1px;font-size:9px}.owner-tabs a span{font-size:19px}.page-heading h2{font-size:25px}.page-heading p{font-size:11px}.system-row{gap:7px}.mini-legend{gap:10px}.primary-metrics .metric strong{font-size:22px}}  .sync-now{background:#252b35;color:#dce7f8;border:1px solid #3d4552;border-radius:6px;padding:7px 11px;font:inherit;font-size:12px;margin:0 0 12px;cursor:pointer} .hero-chart,.overview-chart{background:radial-gradient(ellipse at 80% 0%,#26354b35,transparent 60%),linear-gradient(145deg,#202329,#17191e);border-color:#404650;padding:22px;border-radius:16px;box-shadow:0 12px 32px #0003}.hero-chart .section-head,.overview-chart .section-head{align-items:flex-start}.chart-subtitle{margin:3px 0 8px;font-size:12px;color:#b0b8c5;line-height:1.5}.chart-readout{margin:16px 0 12px;gap:8px}.chart-date-row{display:flex;justify-content:space-between;gap:8px;align-items:center}.chart-date-row small{font-size:10px}.chart-values{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.chart-values>div{padding:10px 12px;background:#171a20;border:1px solid #353b45;border-radius:9px;min-width:0}.chart-values small{font-size:11px;line-height:1.4;min-height:16px}.chart-values strong{font:600 25px system-ui,sans-serif;letter-spacing:-.7px;overflow-wrap:anywhere}.chart-number{color:#55a7ff}.chart-actions{display:flex;gap:8px;justify-content:space-between;align-items:center;margin:10px 0 6px}.chart-actions button{background:#232831;color:#d8dfe9;border:1px solid #3c4552;padding:8px 12px;border-radius:7px;font:inherit;font-size:12px;cursor:pointer}.chart-actions button[aria-expanded="true"]{color:#9acaff;background:#303d50}.interactive-chart:not(.tools-open) .drawing-toolbar,.interactive-chart:not(.tools-open) .drawing-options,.interactive-chart:not(.tools-open) .annotation-note{display:none}.chart-workspace{margin-top:6px;border:1px solid #333943;border-radius:10px;background:#14171c}.chart-canvas{position:relative;padding:8px 4px;min-width:0}.trend-svg{min-height:210px}.chart-tooltip{position:absolute;z-index:3;right:9px;top:9px;min-width:138px;max-width:55%;pointer-events:none;padding:9px 11px;border:1px solid #495565;background:#20252ef5;border-radius:8px;box-shadow:0 5px 18px #0006;font-size:11px}.chart-tooltip[hidden]{display:none}.chart-tooltip.tip-left{right:auto;left:9px}.tip-date{display:block;font-size:10px;color:#bfc7d3;margin-bottom:6px}.tip-values>div{display:flex;justify-content:space-between;gap:10px;margin:4px 0}.tip-values span{color:#bfc7d3}.tip-values strong{font-weight:600;white-space:nowrap}.chart-note{margin-top:12px;color:#aeb7c4;line-height:1.65}.primary-metrics .metric{padding:15px;border-color:#363c46;border-radius:12px;background:linear-gradient(145deg,#242830,#1b1e24)}.primary-metrics .metric strong{font-variant-numeric:tabular-nums;letter-spacing:-.8px}.period-control{padding:4px;gap:3px;background:#1c2026;border-radius:22px}.period-control a{padding:8px 16px;border-radius:18px;font-weight:500;letter-spacing:.2px}.period-control .active{background:#36475d;color:#dcecff}.overview-plot{max-height:300px}.mini-legend{margin:15px 0 10px}.draw-hint{margin-top:10px}.interactive-chart.expanded .trend-svg{max-height:60vh;min-height:0}.chart-scrub{accent-color:#8b9eb8}.analytics-stack{gap:14px}@media(max-width:650px){.hero-chart,.overview-chart{padding:14px;border-radius:13px}.chart-values{gap:5px}.chart-values>div{padding:8px 6px}.chart-values strong{font-size:17px;letter-spacing:-.55px}.chart-values small{font-size:9px}.chart-actions button{padding:7px 9px;font-size:11px}.chart-canvas{padding:5px 0}.trend-svg{min-height:180px}.chart-tooltip{font-size:10px;min-width:115px;padding:6px 8px;top:6px;right:6px}.chart-tooltip.tip-left{left:6px}.primary-metrics .metric{padding:11px}.primary-metrics .metric strong{font-size:22px}.period-control a{padding:7px 13px}.overview-plot{min-height:130px}}  .hero-chart .chart-workspace{display:flex;flex-direction:column;overflow:hidden}.hero-chart .drawing-toolbar{width:100%;display:grid;grid-template-columns:repeat(8,minmax(0,1fr));border-right:0;border-bottom:1px solid #343944;gap:3px;padding:6px}.hero-chart .drawing-toolbar button{font-size:19px;min-height:38px}.hero-chart .drawing-toolbar button span{font-size:9px;line-height:1.15}.hero-chart .tool-divider{display:none}.hero-chart .chart-canvas{width:100%;padding:10px 3px}.hero-chart .trend-svg{width:100%;height:clamp(390px,52vh,650px);min-height:390px;max-height:none}.hero-chart .interactive-chart.expanded .trend-svg{height:clamp(380px,62vh,780px);min-height:380px;max-height:none}.drawing-options .text-choice{width:112px;background:#20252d;color:#eef2f8;border:1px solid #3d4552;border-radius:6px;padding:7px;font-size:12px}.drawing-options{gap:8px}.overview-plot{height:clamp(200px,34vh,340px);max-height:none;width:100%}.hero-chart .chart-tooltip{top:12px}.hero-chart .drawing-toolbar button.active{box-shadow:inset 0 0 0 1px #527baa}.hero-chart .chart-scrub{margin-top:8px}@media(max-width:650px){.hero-chart{padding:10px}.hero-chart .drawing-toolbar{grid-template-columns:repeat(6,minmax(0,1fr));gap:2px;padding:4px}.hero-chart .drawing-toolbar button{min-height:37px;font-size:17px;padding:3px 1px}.hero-chart .drawing-toolbar button span{font-size:8px}.hero-chart .trend-svg{height:430px;min-height:430px;max-height:none}.hero-chart .interactive-chart.expanded .trend-svg{height:54vh;min-height:330px}.hero-chart .chart-canvas{padding:7px 1px}.hero-chart .chart-values small{font-size:10px}.overview-plot{height:220px;min-height:220px}}  header{position:relative;isolation:isolate;overflow:hidden;min-height:118px;display:flex;flex-direction:column;justify-content:center}header span,header h1{position:relative;z-index:2}.brand-photo-strip{position:absolute;inset:0 0 0 auto;width:min(66%,700px);display:flex;justify-content:end;opacity:.34;z-index:0;pointer-events:none}.brand-photo-strip img{width:33.333%;height:100%;object-fit:cover;object-position:center 42%;filter:grayscale(1)}header:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#17191e 5%,#17191ef0 35%,#17191e38 100%);z-index:1}@media(max-width:650px){header{min-height:105px}.brand-photo-strip{width:78%}} </style></head><body><header><div class="brand-photo-strip" aria-hidden="true">'+adminHeaderPhotos()+'</div><span>ETERNALS · DIVINE ORIGIN</span><h1>'+adminEscape(title)+'</h1></header><main><div class="notice"><strong>SANDBOX ONLY.</strong> Test orders are not real sales. Do not fulfill or ship them.</div>'+content+'<div class="foot">Private owner dashboard · Workspace v11 · Do not share your login. Close all private browsing tabs when finished.</div></main>'+(content.includes('id="owner-page"')?'<script>'+adminClient()+'</script>':'')+'</body></html>';
}
function adminResponse(res,status,html){
 res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','X-Robots-Tag':'noindex, nofollow, noarchive','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'sha256-"+createHash('sha256').update(adminClient()).digest('base64')+"'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'X-Frame-Options':'DENY'});res.end(html);
}
const adminPassword=process.env.ADMIN_PASSWORD||'';
let adminRevision=randomUUID();
let adminFailures=0,adminFailureStart=0;
async function handleAdmin(req,res,url){
 if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
 res.setHeader('Cache-Control','no-store, private');res.setHeader('X-Robots-Tag','noindex, nofollow');
 if(adminPassword.length<20)return adminResponse(res,503,adminHtml('Setup required','<p>The owner dashboard is locked until a private admin password is configured.</p>'));
 const now=Date.now();if(now-adminFailureStart>=60000){adminFailureStart=now;adminFailures=0;}
 if(!adminAuth(req.headers.authorization,adminPassword)){
  if(adminFailures>=20){res.setHeader('Retry-After','60');return adminResponse(res,429,adminHtml('Try again later','<p>Too many failed login attempts.</p>'));}
  adminFailures++;res.setHeader('WWW-Authenticate','Basic realm="ETERNALS Owner", charset="UTF-8"');return adminResponse(res,401,adminHtml('Private dashboard','<p>Sign in with your owner credentials.</p>'));
 }
 // The read-only dashboard needs a sandbox Stripe key, not checkout cookie or tax settings.
 if(!/^(sk|rk)_test_/.test(key))return adminResponse(res,503,adminHtml('Stripe setup required','<p>The STRIPE_SECRET_KEY setting must contain a Stripe sandbox secret or restricted key. No real orders are accessible here.</p>'));
 const checkoutWarning=configured()?'':'<div class="notice"><strong>Checkout configuration incomplete.</strong> '+(secret.length<32?'COOKIE_SIGNING_SECRET requires at least 32 characters. ':'')+(!origin.startsWith('https://')?'STORE_ORIGIN must be an HTTPS website address. ':'')+(process.env.TEST_TAX_MODE!=='off'?'TEST_TAX_MODE must be off for this sandbox. ':'')+'</div>';
 if(url.pathname==='/admin/revision')return json(res,200,{revision:adminRevision});
 if(url.pathname==='/admin/order'){
  const id=url.searchParams.get('id')||'';
  if(!/^cs_test_[A-Za-z0-9]+$/.test(id))return adminResponse(res,404,adminHtml('Order not found','<p>Order not found.</p>'));
  const s=await stripe('checkout/sessions/'+encodeURIComponent(id));
  if(!adminOrder(s))return adminResponse(res,404,adminHtml('Order not found','<p>Order not found.</p>'));
  const listing=await stripe('checkout/sessions/'+encodeURIComponent(id)+'/line_items?limit=100&expand%5B%5D=data.price.product');
  const ship=s.collected_information?.shipping_details||s.shipping_details||{},a=ship.address||{},customer=s.customer_details||{},e=adminEscape;
  const lines=listing.data.map(i=>'<div class="line"><span>'+e(i.quantity)+' × '+e(i.description||i.price?.product?.name||'Item')+'</span><strong>'+e(adminMoney(i.amount_total))+'</strong></div>').join('');
  const addr=[ship.name,a.line1,a.line2,[a.city,a.state,a.postal_code].filter(Boolean).join(', '),a.country].filter(Boolean).join('\n');
  return adminResponse(res,200,adminHtml('Order '+id.slice(-12).toUpperCase(),'<p><a href="/admin?tab=orders">← All orders</a></p><div class="panel"><h2>Purchased items</h2>'+lines+(listing.has_more?'<p>Additional items not shown.</p>':'')+'<div class="line"><strong>Gross test payment</strong><strong>'+e(adminMoney(s.amount_total))+'</strong></div></div><div class="panel"><h2>Customer</h2><p>'+e(customer.name||ship.name||'Not supplied')+'</p><p class="addr">'+e(customer.email||'Not supplied')+'</p><p class="addr">'+e(customer.phone||'Not supplied')+'</p><h3>Shipping address</h3><p class="addr">'+e(addr||'Not supplied')+'</p></div><div class="panel"><h2>Email status</h2><p>Owner notification: '+(s.metadata.order_email_sent?'Accepted by provider':'Not marked sent')+'</p><p>Customer confirmation: '+(s.metadata.customer_email_sent?'Accepted by provider':'Not marked sent')+'</p><p class="muted">Provider acceptance does not guarantee inbox delivery.</p></div><div class="panel"><h2>Fulfillment</h2><p>Inventory and UPS tracking are not connected yet.</p></div>'));
 }
 const tab=adminTab(url.searchParams.get('tab'));
 const sessions=[];let cursor='',more=false;
 for(let i=0;i<5;i++){
  const page=await stripe('checkout/sessions?limit=100&status=complete'+(cursor?'&starting_after='+encodeURIComponent(cursor):''));
  if(!Array.isArray(page.data))throw Error('Invalid order list');
  sessions.push(...page.data.filter(adminOrder));more=!!page.has_more;
  if(!more||!page.data.length)break;
  cursor=page.data[page.data.length-1].id;
 }
 const e=adminEscape,range=['7','30','90','all'].includes(url.searchParams.get('range'))?url.searchParams.get('range'):'30';
 const today=new Date().toISOString().slice(0,10),cutoff=range==='all'?0:Date.parse(today+'T00:00:00Z')/1000-(Number(range)-1)*86400;
 const selected=sessions.filter(s=>s.created>=cutoff),gross=selected.reduce((n,s)=>n+s.amount_total,0);
 const estimates=new Map();
 for(let i=0;tab!=='customers'&&tab!=='settings'&&i<Math.min(selected.length,50);i+=5){
 await Promise.all(selected.slice(i,Math.min(i+5,50)).map(async s=>{try{const l=await stripe('checkout/sessions/'+encodeURIComponent(s.id)+'/line_items?limit=100&expand%5B%5D=data.price.product');if(!l.has_more){const v=adminEstimate(s,l.data);if(v)estimates.set(s.id,v);}}catch{}}));
 }
 const sums={merch:0,cost:0,units:0,shipping:0,margin:0},products=new Map();
 for(const v of estimates.values()){for(const k of Object.keys(sums))sums[k]+=v[k];for(const p of v.products){const t=products.get(p.name)||{name:p.name,units:0,revenue:0,cost:0};t.units+=p.units;t.revenue+=p.revenue;t.cost+=p.cost;products.set(p.name,t);}}
 const complete=estimates.size===selected.length;
 const metric=(label,k,note)=>adminMetric(label,(complete?'':'Partial: ')+adminMoney(sums[k]),note,sums[k]<0);
 const nDays=range==='all'?90:Number(range);
 const days=Array.from({length:nDays},(_,i)=>({day:new Date(Date.parse(today+'T00:00:00Z')-(nDays-1-i)*86400000).toISOString().slice(0,10),revenue:0,orders:0,margin:0,cost:0}));
 for(const s of selected){const d=days.find(x=>x.day===new Date(s.created*1000).toISOString().slice(0,10));if(d){d.revenue+=s.amount_total;d.orders++;if(estimates.has(s.id)){d.margin+=estimates.get(s.id).margin;d.cost+=estimates.get(s.id).cost;}}}
 const query=(url.searchParams.get('q')||'').slice(0,100).toLowerCase();
 const matching=selected.filter(s=>!query||[s.id,s.customer_details?.name,s.customer_details?.email,...(estimates.get(s.id)?.products||[]).map(p=>p.name)].some(v=>String(v||'').toLowerCase().includes(query)));
 const nav=adminNav(tab,range);
 const ranges='<div class="nav period-control" aria-label="Reporting period">'+[['7','7D'],['30','30D'],['90','90D'],['all','All']].map(([r,l])=>'<a class="'+(r===range?'active':'')+'" href="/admin?tab='+tab+'&amp;range='+r+'">'+l+'</a>').join('')+'</div>';
 const productRows=[...products.values()].sort((a,b)=>b.revenue-a.revenue).map(p=>'<div class="line"><div><strong>'+e(p.name)+'</strong><p class="muted">'+p.units+' units · Cost '+adminMoney(p.cost)+'</p></div><div>'+adminMoney(p.revenue)+'<p class="'+(p.revenue<p.cost?'loss':'muted')+'">Margin '+adminMoney(p.revenue-p.cost)+'</p></div></div>').join('');
 const analytics='<div id="analytics" class="analytics-stack"><section class="panel hero-chart"><div class="section-head"><div><p class="kicker">Financial performance / '+nDays+' UTC days</p><h2>Financial performance</h2><p class="chart-subtitle">Revenue, estimated margin and product costs over time.</p></div><span class="tag">↗ Analytics</span></div>'+adminChart(days,'revenue',adminMoney,complete)+(!complete?'<p class="muted">Margin and costs unavailable: incomplete order line-item data.</p>':'')+'<p class="chart-note">Gross payments include shipping. Estimated margin excludes fees, shipping expenses, packaging, taxes and refunds. Red shows estimated product costs, not all business expenses. Negative margin appears below zero.</p></section><section class="panel"><div class="section-head"><div><p class="kicker">Order volume / '+nDays+' UTC days</p><h2>Order activity</h2></div><span class="tag">▤ Orders</span></div>'+adminChart(days,'orders',String)+'</section></div>';
 const costs='<section id="costs" class="panel"><h2>Cost assumptions</h2><div class="line"><span>T-shirt</span><strong>$40.00 / unit</strong></div><div class="line"><span>Hoodie</span><strong>$80.00 / unit</strong></div><div class="line"><span>Pants</span><strong>$80.00 / unit</strong></div><p class="muted">Current catalog: tees sell at $50 and hoodies at $70, so a hoodie loses $10 before fees and fulfillment. Pants are not yet connected to checkout. Actual profit requires real expense and refund data. Storefront prices are unchanged.</p></section>';
 const coverage='<p class="muted small-note">Analyzed '+estimates.size+' of '+selected.length+' selected paid test orders for cost estimates. Up to 50 orders per request. '+(more?'Older sessions may be excluded.':'')+'</p>';
 const orderRow=s=>'<div class="order clean-order"><div><strong>Order #'+e(s.id.slice(-12).toUpperCase())+'</strong><p>'+e(new Date(s.created*1000).toISOString().slice(0,10))+' · '+e(s.customer_details?.name||'Customer')+'</p></div><div class="order-end"><strong>'+adminMoney(s.amount_total)+'</strong><small>Paid · test</small><a href="/admin/order?id='+encodeURIComponent(s.id)+'">Details ↗</a></div></div>';
 const orderList=matching.map(s=>orderRow(s)+'<div class="email-meta">Owner email: '+(s.metadata.order_email_sent?'accepted':'not marked sent')+' · Customer email: '+(s.metadata.customer_email_sent?'accepted':'not marked sent')+'</div>').join('');
 const statusRow=(name,detail,ok)=>'<div class="system-row"><div><strong>'+e(name)+'</strong><small>'+e(detail)+'</small></div><span class="system-state '+(ok?'ready':'pending')+'">'+(ok?'● Ready':'○ Pending')+'</span></div>';
 const statusSummary='<div class="panel"><div class="section-head"><h2>Store readiness</h2><a class="sub-link" href="/admin?tab=settings">Details ↗</a></div>'+statusRow('Test checkout','Configuration check',configured())+statusRow('Order notifications','Configuration check, not delivery status',notificationsReady())+statusRow('Live payments','Sandbox only',false)+'</div>';
 const moreMetrics='<div class="metrics primary-metrics">'+metric('Merchandise sales','merch','Excludes shipping')+metric('Shipping collected','shipping','Not shipping expense')+metric('Estimated product costs','cost','Unit cost assumptions')+adminMetric('Units sold',(complete?'':'Partial: ')+sums.units,'Matched items')+'</div>';
 const cards='<div id="overview" class="metrics primary-metrics">'+adminMetric('↗ Gross sales',adminMoney(gross),'Includes shipping')+metric('◇ Estimated margin','margin','Before other expenses')+adminMetric('▤ Paid orders',String(selected.length),'Selected period')+adminMetric('◎ Average order',adminMoney(selected.length?Math.round(gross/selected.length):0),'Gross per order')+'</div>';
 let panel='';
 if(tab==='overview'){
  const previewDays=days.slice(-Math.min(30,days.length));
  panel=cards+'<section class="panel overview-chart"><div class="section-head"><div><p class="kicker">Last '+previewDays.length+' UTC days</p><h2>Sales performance</h2></div><a class="sub-link" href="/admin?tab=analytics&amp;range='+range+'">Full chart ↗</a></div><div class="mini-legend"><span class="legend-blue">Payments</span>'+(complete?'<span class="legend-green">Margin</span><span class="legend-red">Costs</span>':'')+'</div>'+adminOverviewChart(previewDays,complete)+'<p class="chart-note">Gross payments include shipping. Margin is estimated, not net profit.'+(!complete?' Cost data incomplete.':'')+'</p></section><section class="panel"><div class="section-head"><h2>Recent orders</h2><a class="sub-link" href="/admin?tab=orders&amp;range='+range+'">View all ↗</a></div>'+(selected.slice(0,3).map(orderRow).join('')||'<p class="muted">No paid test orders in this period.</p>')+'</section>'+statusSummary;
 }else if(tab==='analytics'){
  panel=cards+analytics+moreMetrics+coverage;
 }else if(tab==='orders'){
  panel='<div class="metrics primary-metrics">'+adminMetric('Paid test orders',String(selected.length),'Selected period')+adminMetric('Gross payments',adminMoney(gross),'Before refunds')+'</div><section id="orders" class="panel"><h2>Order history</h2><p class="muted">Paid ETERNALS sandbox orders only. Shipping and fulfillment editing are not connected.</p><form class="search" method="GET" action="/admin"><input type="hidden" name="tab" value="orders"><input type="hidden" name="range" value="'+e(range)+'"><input name="q" aria-label="Search orders" placeholder="Order, customer or product" value="'+e(query)+'"><button class="action" type="submit">Search</button></form>'+(orderList||'<p class="muted">No matching paid test orders.</p>')+'</section>';
 }else if(tab==='products'){
  const catalogGroups=new Map();for(const [id,p] of catalog){const a=catalogGroups.get(p.name)||{name:p.name,price:p.price,colors:[]};a.colors.push(p.color);catalogGroups.set(p.name,a);}
  const catalogCards=[...catalogGroups.values()].map(p=>'<div class="catalog-card"><div><strong>'+e(p.name)+'</strong><small>'+e(p.colors.join(' · '))+'</small></div><strong>'+adminMoney(p.price)+'</strong></div>').join('');
  panel='<div class="metrics primary-metrics">'+adminMetric('Products',String(catalogGroups.size),'Checkout catalog')+adminMetric('Color variants',String(catalog.size),'Not available stock')+'</div><section class="panel"><h2>Product performance</h2>'+(productRows||'<p class="muted">No matched product sales in this period.</p>')+coverage+'</section><section class="panel"><h2>Active checkout catalog</h2><div class="catalog-grid">'+catalogCards+'</div><p class="muted">Pants and stock editing are not connected yet.</p></section>'+costs;
 }else if(tab==='customers'){
  const grouped=new Map();for(const s of selected){const email=String(s.customer_details?.email||'').trim();if(!email)continue;const k=email.toLowerCase(),a=grouped.get(k)||{email,name:s.customer_details?.name||'Customer',count:0,spent:0,last:0};a.count++;a.spent+=s.amount_total;a.last=Math.max(a.last,s.created);grouped.set(k,a);}
  const buyers=[...grouped.values()].sort((a,b)=>b.last-a.last),repeat=buyers.filter(a=>a.count>1).length;
  panel='<div class="metrics primary-metrics">'+adminMetric('Identified customers',String(buyers.length),'Unique email addresses')+adminMetric('Repeat customers',String(repeat),'More than one paid test order')+'</div><section class="panel"><h2>Customer directory</h2><p class="muted">Grouped by checkout email for the selected period. Sandbox data only.</p>'+(buyers.map(a=>'<div class="catalog-card"><div><strong>'+e(a.name)+'</strong><small>'+e(a.email)+'</small><small>Last order '+e(new Date(a.last*1000).toISOString().slice(0,10))+'</small></div><div class="order-end"><strong>'+adminMoney(a.spent)+'</strong><small>'+a.count+' paid orders</small></div></div>').join('')||'<p class="muted">No identified customers in this period.</p>')+'</section>';
 }else{
  panel='<section class="panel"><h2>Payments & notifications</h2>'+statusRow('Stripe sandbox','Read-only dashboard connected to test sessions',true)+statusRow('Checkout','Required configuration values present',configured())+statusRow('Webhook signing secret','Format check only; not delivery verification',webhookSecret.startsWith('whsec_'))+statusRow('Owner email','Notification configuration check',notificationsReady())+statusRow('Customer sender','Verified sending domain not confirmed',false)+statusRow('Sales tax','Disabled for testing',false)+statusRow('Live payments','Not enabled',false)+'</section><section class="panel"><h2>Store operations</h2>'+statusRow('Shipping','Current test rate $5 per order',true)+statusRow('UPS tracking','Not connected',false)+statusRow('Inventory','Stock controls not connected',false)+statusRow('Custom domain','Deferred until launch',false)+'<p class="muted">Settings are read-only. No secret values are displayed.</p></section>'+costs;
 }
 const headings={overview:['Overview','Your store at a glance'],orders:['Orders','Manage and review paid test orders'],products:['Products','Catalog and product performance'],analytics:['Analytics','Explore your financial data'],customers:['Customers','Review purchase history'],settings:['Settings','Store configuration and launch readiness']};
 const intro='<div class="page-heading"><div><p class="kicker">Owner workspace</p><h2>'+headings[tab][0]+'</h2><p>'+headings[tab][1]+'</p></div><span class="tag sandbox-tag">TEST MODE</span></div>';
 return adminResponse(res,200,adminHtml('Owner dashboard',checkoutWarning+nav+intro+'<p id="live-status" class="live-status">● Loaded '+e(new Date().toISOString().slice(11,19))+' UTC · Auto sync</p><button id="sync-now" class="sync-now" type="button">↻ Refresh now</button>'+(tab==='settings'?'':ranges)+'<div id="owner-page">'+panel+(more?'<p class="muted small-note">Older sessions may be excluded from this view.</p>':'')+'</div>'));

}

const server=http.createServer(async(req,res)=>{
 try{
 res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Content-Type-Options','nosniff');
 const requestUrl=new URL(req.url,'http://localhost');const path=requestUrl.pathname;
 if(path==='/admin'||path==='/admin/order'||path==='/admin/revision'){try{return await handleAdmin(req,res,requestUrl);}catch{return adminResponse(res,502,adminHtml('Dashboard unavailable','<p>Could not retrieve test orders. Please refresh later.</p>'));}}
 if(path==='/health'){return json(res,200,{status:'ok',testPaymentsConfigured:configured(),orderNotificationsConfigured:notificationsReady(),variants:catalog.size});}
 if(path==='/api/stripe-webhook'){
  if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
  const raw=await rawBody(req);
  if(!validSignature(raw,req.headers['stripe-signature'],webhookSecret))return json(res,400,{error:'Invalid webhook signature'});
  let event;try{event=JSON.parse(raw.toString('utf8'));}catch{return json(res,400,{error:'Invalid event'});}
  if(event.livemode!==false||!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))return json(res,200,{received:true});
  const id=event.data?.object?.id;
  if(!/^cs_test_[A-Za-z0-9]+$/.test(id||''))return json(res,400,{error:'Invalid session'});
  const own=event.data?.object?.metadata?.store==='eternals-test'&&event.data?.object?.payment_status==='paid';
  if(own)adminRevision=randomUUID();
  try{await notifyPaidOrder(id);}finally{if(own)adminRevision=randomUUID();}
  return json(res,200,{received:true});
 }

 if(path==='/api/checkout'||path==='/api/status'){
  if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
  if(!configured())return json(res,503,{error:'Test payments not configured yet. No real payments can be made.'});
  if(req.headers.origin!==origin)return json(res,403,{error:'Invalid request origin'});
  const g=guest(req,res);if(!allowCheckoutRequest(g,path)){res.setHeader('Retry-After','60');return json(res,429,{error:'Too many checkout requests. Please try again in a minute.'});}let d;try{d=await body(req);}catch{return json(res,400,{error:'Invalid request'});}
  if(path==='/api/checkout'){
   if(!uuid.test(d?.attempt||''))return json(res,400,{error:'Invalid checkout attempt'});
   let cart;try{cart=validate(d.items);}catch(e){return json(res,400,{error:e.message});}
   const s=await stripe('checkout/sessions','POST',sessionParams(cart,origin,g),'eternals-test-'+g+'-'+d.attempt);
   if(s.livemode!==false||!s.url||!s.url.startsWith('https://checkout.stripe.com/'))throw Error('Invalid test session');
   return json(res,200,{url:s.url});
  }
  if(!/^cs_test_[A-Za-z0-9]+$/.test(d?.sessionId||''))return json(res,400,{error:'Invalid session'});
  const s=await stripe('checkout/sessions/'+encodeURIComponent(d.sessionId));
  if(s.livemode!==false||s.metadata?.guest!==g||s.metadata?.store!=='eternals-test')return json(res,404,{error:'Session not found'});
  return json(res,200,{paid:isPaid(s,g),state:s.status==='expired'?'expired':s.status==='open'?'open':'pending'});
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Method not allowed'});
 if(path==='/'||path==='/index.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?'':page);}
 if(/^\/images\/[a-f0-9]+\.webp$/.test(path)){return readFile(resolve(root,'.'+path),(e,b)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'public, max-age=86400'});res.end(req.method==='HEAD'?'':b);});}
 return json(res,404,{error:'Not found'});
 }catch{return json(res,502,{error:'Test checkout could not be completed. No payment is confirmed.'});}
});

async function sendRequestedEmailDiagnostic(){
 const expiry=Date.parse(process.env.ORDER_EMAIL_TEST_UNTIL||'');
 if(!Number.isFinite(expiry)||Date.now()>expiry||expiry-Date.now()>3600000)return;
 if(!emailKey.startsWith('re_')||!emailFrom||emailTo.toLowerCase()!=='geovanygutierrez329@gmail.com')return;
 const id='cs_test_CustomerReceiptPreview20261209';
 const sample={id,livemode:false,metadata:{store:'eternals-test',guest:'diagnostic',expected_total:'7500'},currency:'usd',amount_total:7500,status:'complete',payment_status:'paid',customer_details:{name:'Sample Customer',email:emailTo},shipping_details:{name:'Sample Customer',address:{line1:'123 Example Street',city:'Example City',state:'CO',postal_code:'80014',country:'US'}}};
 const items=[{quantity:1,amount_total:7000,price:{product:{metadata:{variant:'origin-hoodie',size:'L'}}}}];
 const payload=customerConfirmation(sample,items,origin,emailTo,emailFrom);
 payload.subject='[PREVIEW — NO PAYMENT] ETERNALS — Your order confirmation';
 payload.html=payload.html.replace('Your test order has been confirmed.','This is a simulated order preview.').replace('SANDBOX TEST — no real charge or shipment.','SIMULATED ORDER — no payment or shipment.');
 payload.text=payload.text.replace('SANDBOX TEST — no real charge or shipment.','SIMULATED ORDER — no payment or shipment.');
 const sent=await sendOrderMessage(payload,'eternals-customer-receipt-diagnostic-20261209-v2');
 console.log('CUSTOMER_RECEIPT_DIAGNOSTIC: accepted '+sent+'; embedded images '+payload.attachments.length);
}

server.listen(Number(process.env.PORT||10000),'0.0.0.0');
sendRequestedEmailDiagnostic().catch(()=>console.log('EMAIL_DIAGNOSTIC: request failed'));
