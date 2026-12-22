import {Router} from 'express';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import type {Pool} from 'mysql2/promise';
import {rows,transaction,HttpError} from './sql.js';
import {audit,limit} from './security.js';
import {issueLocked} from './issuance.js';
import {localAdminAllowed} from './local-admin.js';

const reason=z.string().trim().min(3).max(255);
const manual=z.object({email:z.email().max(254),campaignId:z.uuid(),reference:z.string().trim().regex(/^[A-Za-z0-9_-]{3,48}$/),reason}).strict();
export function voucherAdmin(pool:Pool){
 const router=Router();
 router.get('/issue-options',async(_req,res)=>{
  res.json(await rows(pool,`SELECT id,name,face_poisha,validity_days FROM campaigns c
   WHERE state IN ('active','scheduled') AND starts_at<=UTC_TIMESTAMP(3) AND ends_at>UTC_TIMESTAMP(3)
   AND EXISTS(SELECT 1 FROM campaign_outlets co JOIN outlets o ON o.id=co.outlet_id WHERE co.campaign_id=c.id AND o.active=1)
   ORDER BY name`));
 });
 router.post(['/vouchers','/vouchers/:id/action'],async(_req,res,next)=>{
  const age=Date.now()-new Date(res.locals.user.authenticated_at).getTime();
  if(!Number.isFinite(age)||age>900000)throw new HttpError(403,'reauthenticate','Sign in again before changing vouchers.');
  await limit(pool,'voucher-admin:'+res.locals.user.id,60,3600);
  next();
 });
 router.post('/vouchers',async(req,res)=>{
  const input=manual.parse(req.body);
  // Colon is outside the Upmind invoice alphabet. Manual grants cannot collide with signed invoices.
  const reference='TEST:'+input.reference.toUpperCase();
  const result=await transaction(pool,async db=>{
   const [customer]=await rows(db,"SELECT name,email FROM users WHERE email=? AND role='customer'",[input.email.toLowerCase()]);
   if(!customer)throw new HttpError(422,'unknown_customer','Choose an existing customer email.');
   const id=randomUUID();
   await db.execute(`INSERT INTO invoice_requests(id,invoice_number,signed_email,email_key,phone_unverified,customer_name,eligibility)
    VALUES (?,?,?,?,'',?,'review') ON DUPLICATE KEY UPDATE id=id`,[id,reference,customer.email,customer.email,customer.name]);
   const [record]=await rows(db,'SELECT * FROM invoice_requests WHERE invoice_number=? FOR UPDATE',[reference]);
   if(record.id!==id){
    const [prior]=await rows(db,"SELECT id,campaign_id FROM vouchers WHERE request_id=? AND source='manual' LOCK IN SHARE MODE",[record.id]);
    if(!prior||record.email_key!==customer.email||prior.campaign_id!==input.campaignId)
     throw new HttpError(409,'reference_used','This grant reference is already in use.');
    return {id:prior.id,message:'This voucher was already issued. No duplicate created.'};
   }
   const voucher=await issueLocked(db,record,input.campaignId);
   if(!voucher)throw new HttpError(409,'unavailable','Choose an active campaign with an open branch.');
   await audit(db,res.locals.user.id,'voucher.issued',voucher.id,{reference,reason:input.reason});
   return {id:voucher.id,message:'Test voucher issued to '+customer.email+'.'};
  },'read committed');
  res.json(result);
 });
 router.post('/vouchers/:id/action',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);
  const body=z.object({action:z.enum(['revoke','expire']),reason}).strict().parse(req.body);
  await transaction(pool,async db=>{
   const [item]=await rows(db,"SELECT id FROM vouchers WHERE id=? AND state='available' AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE",[id]);
   if(!item)throw new HttpError(409,'unavailable','Only unused, unexpired vouchers can be changed.');
   const state=body.action==='expire'?'expired':'revoked';
   await db.execute('UPDATE vouchers SET state=? WHERE id=?',[state,id]);
   await audit(db,res.locals.user.id,'voucher.'+state,id,{reason:body.reason});
  });
  res.json({message:'Voucher '+(body.action==='expire'?'expired':'revoked')+'.'});
 });
 router.get('/inbox',async(req,res)=>{
  if(!localAdminAllowed(req)||res.locals.user.auth_channel!=='local_admin')throw new HttpError(403,'local_only','Use the local demo administrator.');
  const {page,q}=z.object({page:z.coerce.number().int().min(1).max(100000),q:z.string().trim().max(150)}).parse(req.query);
  const source=` FROM delivery_outbox WHERE LOCATE(LOWER(?),LOWER(CONCAT_WS(' ',kind,JSON_UNQUOTE(JSON_EXTRACT(payload,'$.to')),JSON_UNQUOTE(JSON_EXTRACT(payload,'$.template')),JSON_UNQUOTE(JSON_EXTRACT(payload,'$.invoiceNumber')))))>0`;
  const [count]=await rows(pool,'SELECT COUNT(*) total'+source,[q]);
  const items=await rows(pool,'SELECT id,kind,state,payload,COALESCE(queued_at,next_run) AS created_at'+source+' ORDER BY created_at DESC,id DESC LIMIT 10 OFFSET '+(page-1)*10,[q]);
  res.json({total:Number(count.total),items:items.map(({payload,...row})=>({
   ...row,recipient:payload.to??payload.invoiceNumber,template:payload.template??payload.event,
   message:row.kind==='upmind'?JSON.stringify({event:payload.event,invoiceNumber:payload.invoiceNumber,voucher:payload.voucher,redemption:payload.redemption},null,2):payload.message??(payload.code?'Test verification code '+payload.code:'')
  }))});
 });
 return router;
}
