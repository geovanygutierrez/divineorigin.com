import http from 'node:http';
import {readFile,readFileSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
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
 const p=new URLSearchParams({mode:'payment',success_url:origin+'/?session_id={CHECKOUT_SESSION_ID}#checkout',cancel_url:origin+'/#shopping-bag','shipping_address_collection[allowed_countries][0]':'US','shipping_options[0][shipping_rate_data][display_name]':'Standard US shipping (test)','shipping_options[0][shipping_rate_data][type]':'fixed_amount','shipping_options[0][shipping_rate_data][fixed_amount][amount]':'500','shipping_options[0][shipping_rate_data][fixed_amount][currency]':'usd','metadata[store]':'eternals-test','metadata[guest]':guest,'metadata[expected_total]':String(cart.total),'payment_intent_data[metadata][store]':'eternals-test'});
 cart.lines.forEach((v,n)=>{const x='line_items['+n+']';p.set(x+'[quantity]',String(v.qty));p.set(x+'[price_data][currency]','usd');p.set(x+'[price_data][unit_amount]',String(v.price));p.set(x+'[price_data][product_data][name]',v.name+' — '+v.color+' / '+v.size);p.set(x+'[price_data][product_data][metadata][variant]',v.id);p.set(x+'[price_data][product_data][metadata][size]',v.size);});
 return p;
}
function isPaid(s,guest){
 return s?.livemode===false&&s?.metadata?.store==='eternals-test'&&s.metadata.guest===guest&&s.currency==='usd'&&s.amount_total===Number(s.metadata.expected_total)&&s.status==='complete'&&s.payment_status==='paid';
}
const root=resolve('public');
const original=readFileSync(resolve(root,'index.html'),'utf8');
const start=original.indexOf("checkoutStart.addEventListener('click',async()=>");
const end=original.indexOf('routeCheckout();checkReturn();',start);
if(start<0||end<0)throw Error('Checkout patch markers not found');
const browser=String.raw`const directCheckout=document.querySelector('#shopping-bag .bag-checkout');
const bagPaymentMessage=document.createElement('p');bagPaymentMessage.setAttribute('role','status');bagPaymentMessage.setAttribute('aria-live','polite');bagPaymentMessage.className='bag-note';directCheckout.after(bagPaymentMessage);
async function openStripeCheckout(event){event.preventDefault();if(busy||!bag.length)return;busy=true;checkoutStart.disabled=true;directCheckout.setAttribute('aria-disabled','true');directCheckout.textContent='Opening secure checkout…';checkoutMessage.textContent='Opening Stripe test checkout…';bagPaymentMessage.textContent='Opening Stripe secure payment…';let redirected=false;try{const cart=JSON.stringify(bag);let saved;try{saved=JSON.parse(sessionStorage.getItem('eternals-attempt')||'null');}catch{}if(!saved||saved.cart!==cart){saved={cart,attempt:crypto.randomUUID()};sessionStorage.setItem('eternals-attempt',JSON.stringify(saved));}const r=await fetch('/api/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:bag,attempt:saved.attempt})});const d=await r.json();if(!r.ok||!d.url)throw Error(d.error||'Checkout unavailable');if(!d.url.startsWith('https://checkout.stripe.com/'))throw Error('Invalid checkout destination');location.assign(d.url);redirected=true;}catch(e){checkoutMessage.textContent=e.message;bagPaymentMessage.textContent=e.message;}finally{if(!redirected){busy=false;checkoutStart.disabled=false;directCheckout.removeAttribute('aria-disabled');directCheckout.textContent='Checkout';}}}
directCheckout.addEventListener('click',openStripeCheckout);checkoutStart.addEventListener('click',openStripeCheckout);
window.addEventListener('pageshow',()=>{busy=false;checkoutStart.disabled=false;directCheckout.removeAttribute('aria-disabled');directCheckout.textContent='Checkout';bagPaymentMessage.textContent='';});
async function checkReturn(){const sid=new URLSearchParams(location.search).get('session_id');if(!sid)return;location.hash='checkout';checkoutStart.hidden=true;checkoutMessage.textContent='Verifying test payment…';try{const r=await fetch('/api/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId:sid})});const d=await r.json();if(!r.ok)throw Error(d.error);if(d.paid){bag=[];save();render();showOrder();sessionStorage.removeItem('eternals-attempt');checkoutMessage.textContent='Test payment verified by Stripe. No real charge was made.';}else{checkoutStart.hidden=false;checkoutMessage.textContent='Payment is not confirmed. Check your test dashboard before retrying.';}}catch(e){checkoutMessage.textContent='Unable to verify payment: '+e.message;}finally{history.replaceState(null,'',location.pathname+'#checkout');}}
`;
const page=(original.slice(0,start)+browser+original.slice(end)).replace('<a class="bag-checkout" href="#checkout">Checkout</a>','<a class="bag-checkout" href="#checkout" style="display:block;text-align:center;background:#5b4333;color:#fff;cursor:pointer">Checkout</a>');
if(process.argv.includes('--self-test')){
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
 assert.ok(page.includes('event.preventDefault();if(busy||!bag.length)return'));
 assert.equal(params.get('cancel_url'),'https://example.com/#shopping-bag');
 assert.ok(page.includes("location.assign(d.url)"));
 new Function(browser);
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
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){let s='';for await(const c of req){s+=c;if(s.length>20000)throw Error('Request too large');}return JSON.parse(s);}
async function stripe(path,method='GET',params,idempotency){
 const headers={Authorization:'Bearer '+key,'Stripe-Version':'2025-02-24.acacia'};
 if(params)headers['Content-Type']='application/x-www-form-urlencoded';
 if(idempotency)headers['Idempotency-Key']=idempotency;
 const r=await fetch('https://api.stripe.com/v1/'+path,{method,headers,body:params,signal:AbortSignal.timeout(20000)});
 const s=await r.json();if(!r.ok)throw Error('Stripe rejected the test request');return s;
}
const server=http.createServer(async(req,res)=>{
 try{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/health'){return json(res,200,{status:'ok',testPaymentsConfigured:configured(),variants:catalog.size});}
 if(path==='/api/checkout'||path==='/api/status'){
  if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
  if(!configured())return json(res,503,{error:'Test payments not configured yet. No real payments can be made.'});
  if(req.headers.origin!==origin)return json(res,403,{error:'Invalid request origin'});
  const g=guest(req,res);let d;try{d=await body(req);}catch{return json(res,400,{error:'Invalid request'});}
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
  return json(res,200,{paid:isPaid(s,g)});
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'Method not allowed'});
 if(path==='/'||path==='/index.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?'':page);}
 if(/^\/images\/[a-f0-9]+\.webp$/.test(path)){return readFile(resolve(root,'.'+path),(e,b)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'public, max-age=86400'});res.end(req.method==='HEAD'?'':b);});}
 return json(res,404,{error:'Not found'});
 }catch{return json(res,502,{error:'Test checkout could not be completed. No payment is confirmed.'});}
});
server.listen(Number(process.env.PORT||10000),'0.0.0.0');
