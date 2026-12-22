import {subject} from './transports.js';
import {runTestWorker} from './deliveries.js';
import {limit} from './security.js';
import {Router} from 'express';
import type {Pool} from 'mysql2/promise';
import {z} from 'zod';
import {audit} from './security.js';
import {HttpError,rows,transaction} from './sql.js';

export function deliveryAdminRouter(pool:Pool){
 const router=Router();
 router.get('/deliveries',async(req,res)=>{
  const state=z.enum(['failed','pending','leased','delivered','all']).default('all').parse(req.query.state);
  const page=z.coerce.number().int().min(1).max(1000000).default(1).parse(req.query.page);
  const jobs=await rows(pool,`SELECT d.payload,d.id,d.kind,d.state,d.attempts,d.last_error,d.next_run,d.lease_until,
   d.created_at,r.reference,r.refund_sync FROM delivery_outbox d
   LEFT JOIN redemptions r ON d.delivery_key=CONCAT('redemption:',r.id)
   WHERE (?='all' OR d.state=?)
   ORDER BY FIELD(d.state,'failed','leased','pending','delivered'),d.created_at DESC,d.id
   LIMIT 21 OFFSET ${(page-1)*20}`,[state,state]);
  res.json({jobs:jobs.slice(0,20).map(({payload,...job})=>({...job,recipient:payload.to,subject:job.kind==='upmind'?'Callback':subject(payload),transport:payload.transport||'Local'})),more:jobs.length>20});
 });
 router.post('/deliveries/process',async(_req,res)=>{
  await limit(pool,'manual-worker:'+res.locals.user.id,12,60);
  res.json({processed:await runTestWorker(pool)});
 });
 router.get('/deliveries/:id/attempts',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);
  res.json(await rows(pool,`SELECT attempt_no,started_at,finished_at,outcome,http_status,retry_at
   FROM delivery_attempts WHERE job_id=? ORDER BY started_at DESC`,[id]));
 });
 router.post('/deliveries/:id/resend',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);
  const {reason}=z.object({reason:z.string().trim().min(3).max(255)}).strict().parse(req.body);
  await transaction(pool,async db=>{
   const [job]=await rows(db,"SELECT state,kind,attempts,delivery_key,last_error FROM delivery_outbox WHERE id=? FOR UPDATE",[id]);
   const blocked=job?.kind==='sms'&&job.state==='pending'&&job.delivery_key.startsWith('manual-voucher:')&&job.last_error?.startsWith('BulkSMSBD 1032');
   if(!job||(!blocked&&job.state!=='failed')||/^(otp|bind|outlet-phone|invitation|invite-resend):/.test(job.delivery_key))
    throw new HttpError(409,'invalid_state','Retry failed messages only. Request fresh codes or resend from Team access.');
   if(blocked)await db.execute("UPDATE delivery_outbox SET last_error=NULL,next_run=UTC_TIMESTAMP(3) WHERE id=?",[id]);
   else await db.execute("UPDATE delivery_outbox SET state='pending',attempts=0,last_error=NULL,next_run=UTC_TIMESTAMP(3) WHERE id=?",[id]);
   await audit(db,res.locals.user.id,'delivery.resend',id,{reason,previousAttempts:job.attempts});
  });
  res.status(202).json({state:'pending'});
 });
 return router;
}
