import {estimateContact} from '@/shared/estimate-contact';
import {solarCatalog,solarEstimate,planCalculation} from './solar';
import {validateSolarCatalog} from '@/shared/solar';
import {parseCameraSetups} from '@/shared/cctv-report';
import {serviceAccountsHandle} from './service-accounts';
import {defaultQuoteTerms} from '@/shared/commerce';
import {receiptsHandle} from './receipts';
import {enquiryStatuses,publicUpdates} from '@/shared/enquiry-updates';
import {repairBody} from './repair';
import {customerAuthHandle,currentCustomer} from './customer-auth';
import {commerceHandle} from './commerce';
import {validatePlan,planSummary,planDefinitions} from '@/shared/service-plans';
import {buildCctv} from './cctv';
import {database,media} from './database';
import {products,projects,settings} from './catalog';
import {calculate} from './pricing';
import {isAdmin} from './auth';
import {createCctvReportPdf,createEstimatePdf,pdfResponse} from './pdf';
import {alertStaff,staffAlertsEnabled} from './staff-alert';
import {notifyCustomer} from './customer-notify';
import {categories} from '@/shared/models';
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const previewHits=new Map<string,number[]>();
function str(v:unknown,max=5000){if(typeof v!=='string'||v.length>max)throw new Error('Please check the text fields.');return v.trim();}
function imagePath(v:unknown){const p=str(v,200);if(p&&p!=='/solar-cctv.webp'&&!/^\/shop\/[a-z0-9-]+\.(png|jpg|webp)$/.test(p)&&!/^\/api\/media\/[a-f0-9-]+\.(png|jpg|webp)$/.test(p))throw new Error('Upload an image first.');return p;}
function projectImages(body:Record<string,any>){const raw=Array.isArray(body.images)?body.images:(body.image?[body.image]:[]);if(raw.length>12)throw new Error('Add up to 12 photos for one project.');const images:string[]=[];for(const item of raw){if(typeof item!=='string')throw new Error('Upload an image first.');const path=imagePath(item);if(path&&!images.includes(path))images.push(path);}return images;}
export async function handle(req:Request):Promise<Response>{try{
const customerResponse=await customerAuthHandle(req);if(customerResponse)return customerResponse;
const serviceResponse=await serviceAccountsHandle(req);if(serviceResponse)return serviceResponse;
const receiptResponse=await receiptsHandle(req);if(receiptResponse)return receiptResponse;
const commerceResponse=await commerceHandle(req);if(commerceResponse)return commerceResponse;
const path=new URL(req.url).pathname.replace('/api/','');
if(req.method==='POST'){const origin=req.headers.get('origin');if(origin&&origin!==new URL(req.url).origin)return json({error:'Request origin not allowed.'},403);}
if(path.startsWith('media/')&&req.method==='GET'){const key=path.slice(6);if(!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(key))return json({error:'Not found'},404);const object=await media().get(key);if(!object)return json({error:'Not found'},404);return new Response(object.body,{headers:{'Content-Type':object.httpMetadata?.contentType||'application/octet-stream','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'}});}
if(path==='estimate-role'&&req.method==='GET'){
  if(await isAdmin(req))return json({role:'admin'});
  const customer=await currentCustomer(req);
  const technician=customer&&await database().prepare('SELECT customer_id FROM technician_users WHERE customer_id=?').bind(customer.id).first();
  return json({role:technician?'technician':null});
}
if(path==='settings'&&req.method==='GET')return json(await settings());
if(path==='catalog'&&req.method==='GET')return json({products:await products(),projects:await projects(),settings:await settings()});
if(path.startsWith('estimate/')&&req.method==='GET'&&path!=='estimate/preview'){const id=path.slice(9);if(!/^[a-f0-9-]{36}$/.test(id))return json({error:'Not found'},404);const row=await database().prepare('SELECT data FROM enquiries WHERE id=?').bind(id).first<{data:string}>();if(!row)return json({error:'Not found'},404);const data=JSON.parse(row.data);return pdfResponse(await createEstimatePdf(data,await settings()),`Finch-${data.reference||'estimate'}.pdf`);}
if(path.startsWith('admin')){if(!await isAdmin(req))return json({error:'Administrator access is required.'},403);
if(path.startsWith('admin/repair-photo/')&&req.method==='GET'){const key=path.slice('admin/repair-photo/'.length);if(!/^[a-f0-9-]+\.(png|jpg|webp)$/.test(key))return json({error:'Not found'},404);const object=await media(true).get(key);if(!object)return json({error:'Not found'},404);return new Response(object.body,{headers:{'Content-Type':object.httpMetadata.contentType,'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff'}});}
if(path==='admin/cctv-report'&&req.method==='GET'){
 const {results}=await database().prepare('SELECT id, customer, site, inspection_date AS inspectionDate, issued_at AS issuedAt FROM cctv_reports ORDER BY issued_at DESC, id DESC').all();
 return json({reports:results});
}
if(path.startsWith('admin/cctv-report/')&&req.method==='GET'){
 const id=path.slice('admin/cctv-report/'.length);
 if(!/^[a-f0-9]{64}$/.test(id))return json({error:'Report not found.'},404);
 const row=await database().prepare('SELECT data, issued_at FROM cctv_reports WHERE id=?').bind(id).first<{data:string;issued_at:number}>();
 if(!row)return json({error:'Report not found.'},404);
 const {report,brand}=JSON.parse(row.data);
 return pdfResponse(await createCctvReportPdf({...report,issuedAt:row.issued_at},brand),`Finch-CCTV-Report-${report.inspectionDate}.pdf`);
}
if(path==='admin/solar'&&req.method==='GET')return json(await solarCatalog());
if(path==='admin'&&req.method==='GET'){const rows=await database().prepare('SELECT id,reference,data,status,created_at FROM enquiries ORDER BY created_at DESC LIMIT 200').all();return json({products:await products(true),projects:await projects(true),settings:await settings(),alertsEnabled:staffAlertsEnabled(),enquiries:rows.results.map((r:any)=>({...JSON.parse(r.data),status:r.status}))});}
if(path==='admin/upload'&&req.method==='POST'){if(Number(req.headers.get('content-length'))>8_500_000)throw new Error('Use an image smaller than 8 MB.');const form=await req.formData();const file=form.get('file');if(!(file instanceof File)||file.size>8_000_000||file.size===0)throw new Error('Choose an image up to 8 MB.');const buffer=await file.arrayBuffer();const b=new Uint8Array(buffer);const jpg=b[0]===255&&b[1]===216&&b[2]===255;const png=b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71;const webp=String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';if(!jpg&&!png&&!webp)throw new Error('Upload a JPG, PNG or WebP image.');const ext=jpg?'jpg':png?'png':'webp';const key=`${crypto.randomUUID()}.${ext}`;await media().put(key,buffer,{httpMetadata:{contentType:`image/${jpg?'jpeg':ext}`}});return json({url:`/api/media/${key}`});}
}
if(req.method!=='POST')return json({error:'Not found'},404);
if(path!=='repairs'&&Number(req.headers.get('content-length'))>100000)return json({error:'Request too large'},413);
const repair=path==='repairs'?await repairBody(req):null;const body=(repair?repair.body:await req.json()) as Record<string,any>; if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('Invalid request.');
if(path==='solar-sizing'){
 const plan=validatePlan(body.plan);
 if(plan.service!=='solar')throw Error('Choose solar power installation.');
 return json(await solarEstimate(plan));
}
if(path==='admin/solar'){
 const catalog=validateSolarCatalog(body);
 const current=await database().prepare("SELECT data FROM settings WHERE id='solar-sizing'").first<{data:string}>();
 if(current&&(JSON.parse(current.data).revision??0)!==(body.revision??0))return json({error:'Solar settings changed. Reload before saving.'},409);
 const saved={...catalog,revision:Date.now()};
 const result=current
  ?await database().prepare("UPDATE settings SET data=? WHERE id='solar-sizing' AND data=?").bind(JSON.stringify(saved),current.data).run()
  :await database().prepare("INSERT OR IGNORE INTO settings(id,data) VALUES ('solar-sizing',?)").bind(JSON.stringify(saved)).run();
 if(result.meta.changes!==1)return json({error:'Solar settings changed. Reload before saving.'},409);
 return json(saved);
}
if(path==='admin/cctv-report'){
 const inspectionDate=str(body.inspectionDate,10);
 const date=new Date(`${inspectionDate}T12:00:00Z`);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(inspectionDate)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==inspectionDate){
  throw new Error('Enter a valid inspection date.');
 }
 const report={
  inspectionDate,customer:str(body.customer,120),site:str(body.site,200),technician:str(body.technician,120),
  cameraSetups:parseCameraSetups(body.cameraSetups),
  equipment:str(body.equipment??'',2200),condition:str(body.condition??'',2200),recommendations:str(body.recommendations??'',2200),
 };
 if(!report.customer||!report.site||!report.technician||(!report.cameraSetups.length&&(!report.equipment||!report.condition))){
  throw new Error('Enter the customer, site, technician and camera setup.');
 }
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(report)));
 const id=Buffer.from(digest).toString('hex');
 const db=database();
 const existing=await db.prepare('SELECT data, issued_at FROM cctv_reports WHERE id=?').bind(id).first<{data:string;issued_at:number}>();
 const issuedAt=existing?.issued_at??Date.now();
 const brand=existing?JSON.parse(existing.data).brand:await settings();
 const bytes=await createCctvReportPdf({...report,issuedAt},brand);
 if(!existing){
  await db.prepare('INSERT INTO cctv_reports (id,customer,site,inspection_date,issued_at,data) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
   .bind(id,report.customer,report.site,inspectionDate,issuedAt,JSON.stringify({report,brand:{phone:brand.phone,email:brand.email,area:brand.area}})).run();
 }
 return pdfResponse(bytes,`Finch-CCTV-Report-${inspectionDate}.pdf`);
}
if(path==='estimate/preview'){const contactDetails=estimateContact(body);const clip=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';const now=Date.now();const ip=req.headers.get('x-finch-client-ip')||'local';const hits=(previewHits.get(ip)||[]).filter(t=>now-t<600000);if(hits.length>=20)return json({error:'Please wait a few minutes before downloading another estimate.'},429);hits.push(now);previewHits.set(ip,hits);const plan=body.plan?validatePlan(body.plan):null;const catalog=await products();const cctv=body.cctv?buildCctv(body.cctv,catalog):null;const calculation=cctv?cctv.calculation:(plan?await planCalculation(plan):calculate(body.items,catalog));if(!calculation.lines.length)throw new Error('Add an item before downloading an estimate.');const pdf=await createEstimatePdf({...contactDetails,location:clip(body.location,200),notes:clip(body.notes,3000),calculation,...(cctv?{cctvSummary:cctv.summary}:{}),...(plan?{planSummary:planSummary(plan)}:{}),createdAt:now},await settings());return body.format==='base64'?json({pdf:Buffer.from(pdf).toString('base64')}):pdfResponse(pdf,'Finch-estimate.pdf');}
if(path==='plan'){const plan=validatePlan(body.plan);const calculation=await planCalculation(plan);return json({plan,summary:planSummary(plan),calculation});}
if(path==='cctv')return json(buildCctv(body.config,await products()));
if(path==='calculate')return json(calculate(body.items,await products()));
if(path==='enquiries'||path==='repairs'){
if(body.website)return json({error:'Unable to submit this request.'},400);if(body.consent!==true)throw new Error('Please agree to be contacted about this request.');
const name=str(body.name,100),phone=str(body.phone,40),location=str(body.location,200),notes=str(body.notes||'',3000);if(!name||!location||!/^\+?[\d ()-]{7,30}$/.test(phone))throw new Error('Enter your name, phone number and location.');if(body.cctv&&body.plan)throw new Error('Submit one service plan at a time.');const plan=body.plan?validatePlan(body.plan):null;const catalog=await products();const cctv=body.cctv?buildCctv(body.cctv,catalog):null;const calculation=cctv?cctv.calculation:(plan?await planCalculation(plan):calculate(body.items,catalog));if(!calculation.lines.length&&!notes)throw new Error('Choose an item or describe your request.');
const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(req.headers.get('x-finch-client-ip')||'local'));const rateKey=Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');const recent=await database().prepare('SELECT count(*) AS n FROM enquiries WHERE rate_key=? AND created_at>?').bind(rateKey,Date.now()-600000).first<{n:number}>();if((recent?.n||0)>=5)return json({error:'Please wait a few minutes before sending another request.'},429);
let repairPhoto='';if(repair?.photo){const key=`${crypto.randomUUID()}.${repair.photo.ext}`;await media(true).put(key,repair.photo.buffer);repairPhoto=`/api/admin/repair-photo/${key}`;}
const id=crypto.randomUUID();const reference=`FN-${id.slice(0,8).toUpperCase()}`;const account=await currentCustomer(req);if(path==='enquiries'&&account&&await database().prepare('SELECT customer_id FROM technician_users WHERE customer_id=?').bind(account.id).first()){if(!calculation.lines.length||calculation.lines.some(l=>l.unitPrice==null))throw Error('Use Prepare customer quotation in your technician account to enter prices for unpriced work.');const submitted=await commerceHandle(new Request(new URL('/api/commerce/technician',req.url),{method:'POST',headers:{cookie:req.headers.get('cookie')||'',origin:new URL(req.url).origin,'content-type':'application/json'},body:JSON.stringify({name,phone,location,scope:notes,project:cctv?cctv.summary:plan?planSummary(plan):'Equipment estimate',lines:calculation.lines,deposit:0,terms:defaultQuoteTerms,expires:new Date(Date.now()+10*86400000).toISOString().slice(0,10)})}));if(!submitted?.ok)return submitted||json({error:'Unable to submit quotation.'},400);const quote=await submitted.json();return json({technicianQuote:true,reference:quote.reference},201);}
const data={id,reference,name,phone,location,notes,calculation,...(repair?{requestType:'repair',repairEquipment:body.repairEquipment,repairPhoto}:{}),...(account?.email?{email:account.email}:{}),...(cctv?{cctv:cctv.config,cctvSummary:cctv.summary}:{}),...(plan?{plan,planSummary:planSummary(plan)}:{}),createdAt:Date.now()};await database().prepare('INSERT INTO enquiries (id,reference,data,status,created_at,rate_key,customer_id) VALUES (?,?,?,?,?,?,?)').bind(id,reference,JSON.stringify(data),'new',data.createdAt,rateKey,account?.id||null).run();const summary=calculation.lines.slice(0,3).map(l=>`${l.quantity} x ${l.name}`).join(', ');void alertStaff({kind:calculation.lines.length?'estimate':'enquiry',reference,id,name,phone,location,detail:summary||notes.slice(0,140)});return json({id,reference,calculation,settings:await settings()},201);
}
if(path==='admin/products/stock'){
 const id=str(body.id,100);
 const {stockQuantity,expectedStock}=body;
 if(typeof stockQuantity!=='number'||!Number.isInteger(stockQuantity)||stockQuantity<0||stockQuantity>1000000)
  return json({error:'Enter a whole stock quantity between 0 and 1,000,000.'},400);
 if(typeof expectedStock!=='number'||!Number.isInteger(expectedStock)||expectedStock<0)
  return json({error:'Refresh the stock count and try again.'},400);
 const product=(await products(true)).find(item=>item.id===id&&item.featured);
 if(!product)return json({error:'Shop product not found.'},404);
 const result=await database().prepare(`INSERT INTO products(id,data)
  SELECT ?,? WHERE ?=0 OR EXISTS (SELECT 1 FROM products WHERE id=?)
  ON CONFLICT(id) DO UPDATE SET data=json_set(products.data,'$.stockQuantity',?)
  WHERE COALESCE(json_extract(products.data,'$.stockQuantity'),0)=?`)
  .bind(id,JSON.stringify({...product,stockQuantity}),expectedStock,id,stockQuantity,expectedStock).run();
 if(!result.meta.changes)return json({error:'Stock changed since this row was loaded. Review the current count and try again.'},409);
 return json({stockQuantity});
}
if(path==='admin/products'){const id=str(body.id||crypto.randomUUID(),100);const name=str(body.name,160);if(!name)throw new Error('Enter a product name.');const price=body.price===null||body.price===''?null:Number(body.price);if(price!==null&&(!Number.isFinite(price)||price<0||price>100000000))throw new Error('Enter a valid price.');const category=str(body.category,100);if(!categories.includes(category))throw new Error('Choose a service category.');const existingProduct=(await products(true)).find(p=>p.id===id);const stockQuantity=body.stockQuantity===undefined?existingProduct?.stockQuantity:Number(body.stockQuantity);
if(stockQuantity!==undefined&&(!Number.isInteger(stockQuantity)||stockQuantity<0||stockQuantity>1000000))throw Error('Enter a stock quantity between 0 and 1,000,000.');
const data={id,name,category,stockQuantity,stockStatus:['in-stock','out-of-stock','on-request'].includes(body.stockStatus)?body.stockStatus:(existingProduct?.stockStatus||'on-request'),featured:body.featured===undefined?(existingProduct?.featured??false):body.featured===true,description:str(body.description),price:price===null?null:Math.round(price*100)/100,image:imagePath(body.image||''),published:body.published===true,unit:str(body.unit||'item',30),availability:str(body.availability||'Enquire for availability',100)};await database().prepare(`INSERT INTO products (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=CASE WHEN ? AND json_type(products.data,'$.stockQuantity') IS NOT NULL THEN json_set(excluded.data,'$.stockQuantity',json_extract(products.data,'$.stockQuantity')) ELSE excluded.data END`).bind(id,JSON.stringify(data),body.stockQuantity===undefined?1:0).run();return json(data);}
if(path==='admin/projects'){const id=str(body.id||crypto.randomUUID(),100);const title=str(body.title,160);if(!title)throw new Error('Enter a project title.');const images=projectImages(body);const data={id,title,category:str(body.category,100),location:str(body.location,200),description:str(body.description),image:images[0]||'',images,published:body.published===true};if(data.published&&!data.image)throw new Error('Add a project photo before publishing.');await database().prepare('INSERT INTO projects (id,data) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(id,JSON.stringify(data)).run();return json(data);}
if(path==='admin/settings'){const existing=await settings();const data={...existing,phone:str(body.phone,40),email:str(body.email,160),area:str(body.area,300)};for(const key of ['tiktok','youtube','x','instagram'] as const){if(body[key]===undefined)continue;const value=str(body[key],500);if(value){let url:URL;try{url=new URL(value);}catch{throw new Error('Enter a complete social profile URL.');}const hosts={tiktok:['tiktok.com','www.tiktok.com'],youtube:['youtube.com','www.youtube.com','m.youtube.com'],x:['x.com','www.x.com','twitter.com','www.twitter.com'],instagram:['instagram.com','www.instagram.com']};if(url.protocol!=='https:'||url.username||url.password||!hosts[key].includes(url.hostname)||url.pathname==='/')throw new Error('Use an HTTPS profile link from the matching social platform.');}data[key]=value;}if(data.phone&&!/^\+?[\d ()-]{7,30}$/.test(data.phone))throw new Error('Enter a valid phone number.');if(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))throw new Error('Enter a valid email.');await database().prepare("INSERT INTO settings (id,data) VALUES ('business',?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").bind(JSON.stringify(data)).run();return json(data);}
if(path==='admin/status'){
const id=str(body.id,100);const existing=await database().prepare('SELECT reference,data,status,customer_id FROM enquiries WHERE id=?').bind(id).first<{reference:string;data:string;status:string;customer_id:string|null}>();if(!existing)return json({error:'Enquiry not found.'},404);
const old=JSON.parse(existing.data);if(body.updatedAt!==undefined&&body.updatedAt!==(old.updatedAt||0))return json({error:'This enquiry changed. Reload it before saving.'},409);
const notesOnly=body.notesOnly===true;const status=notesOnly?existing.status:body.status;if(!Object.hasOwn(enquiryStatuses,status))throw Error('Invalid status');
const message=body.customerMessage===undefined?'':str(body.customerMessage,1500);const internalNotes=body.internalNotes===undefined?(old.internalNotes||''):str(body.internalNotes,3000);
const updates=publicUpdates(old.updates);const published=!notesOnly&&(message.length>0||status!==existing.status);if(!notesOnly&&!published)throw Error('Add customer feedback or choose a different status.');
const now=Date.now();const update=published?{id:crypto.randomUUID(),at:now,status,message}:null;
const next={...old,internalNotes,updatedAt:now,...(update?{customerMessage:message,updates:[...updates,update]}:{})};
const saved=await database().prepare('UPDATE enquiries SET data=?,status=? WHERE id=? AND data=? AND status=?').bind(JSON.stringify(next),status,id,existing.data,existing.status).run();if(!saved.meta.changes)return json({error:'This enquiry changed. Reload it before saving.'},409);
if(update&&existing.customer_id)void notifyCustomer({id,kind:'enquiry',status,reference:existing.reference,name:old.name,customerMessage:message,updateId:update.id});return json({ok:true});}

return json({error:'Not found'},404);
}catch(e){console.error('Finch request failed',e instanceof Error?e.message:'Unknown error');return json({error:e instanceof Error&&!/SQL|D1|R2|database|binding|syntax/i.test(e.message)?e.message:'We could not complete that request. Please try again.'},400);}}

