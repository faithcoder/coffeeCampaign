import {enqueueMessage} from './templates.js';
import {Router} from 'express';
import {randomBytes,randomUUID} from 'node:crypto';
import type {Pool} from 'mysql2/promise';
import {z} from 'zod';
import {rows,transaction,HttpError} from './sql.js';
import {shortCode,publishBranch} from './branches.js';
import {audit,hash,limit,hashPin} from './security.js';


const name=z.string().trim().min(1).max(120);
const contact=z.object({
 admin_name:z.string().trim().max(120).default(''),
 admin_email:z.union([z.email().max(254),z.literal('')]).default(''),
 admin_phone:z.string().trim().regex(/^(?:\+?\d[\d ()-]{4,22}\d)?$/).default('')
});
const branchFields=contact.extend({name,pin:z.string().optional(),publish:z.enum(['yes','no']).default('yes'),address:z.string().trim().min(3).max(500)});
async function addBranch(db:import('mysql2/promise').PoolConnection,partnerId:string,b:z.infer<typeof branchFields>){
 const id=randomUUID(),pin=b.pin?hashPin(b.pin):null;
 const code=await shortCode(db,c=>db.execute('INSERT INTO outlets(id,partner_id,code,name,address,admin_name,admin_email,admin_phone,pin_hash) VALUES (?,?,?,?,?,?,?,?,?)',
  [id,partnerId,c,b.name,b.address,b.admin_name,b.admin_email,b.admin_phone,pin]));
 const campaigns=b.publish==='yes'?await publishBranch(db,id):0;
 return {id,code,campaigns};
}
export function partnerAdminRouter(pool:Pool){
 const router=Router(); // Mounted after the administrator authorization middleware.
 router.post('/partner-outlets/:id/publish',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);
  res.json(await transaction(pool,async db=>{
   const [branch]=await rows(db,"SELECT code FROM outlets WHERE id=? AND active=1 AND archived=0 FOR UPDATE",[id]);
   if(!branch)throw new HttpError(409,'inactive','Activate this branch first.');
   let code=branch.code;
   if(/^[0-9]{4}$/.test(code)){
    const [taken]=await rows(db,'SELECT id FROM outlets WHERE code=?',['BR-'+code]);
    if(taken)code=await shortCode(db,c=>db.execute('UPDATE outlets SET code=? WHERE id=?',[c,id]));
    else{
     code='BR-'+code;
     await db.execute('UPDATE outlets SET code=? WHERE id=?',[code,id]);
    }
    await audit(db,res.locals.user.id,'branch.short_code',id,{previous:branch.code});
   }else if(/^BR-[0-9A-F]{12}$/i.test(code)){
    code=await shortCode(db,c=>db.execute('UPDATE outlets SET code=? WHERE id=?',[c,id]));
    await audit(db,res.locals.user.id,'branch.short_code',id,{previous:branch.code});
   }
   const campaigns=await publishBranch(db,id);
   await audit(db,res.locals.user.id,'branch.published',id,{campaigns});
   return {code,campaigns};
  }));
 });
 router.get('/partner-options',async(_req,res)=>{
  res.json(await rows(pool,'SELECT id,name FROM partners WHERE archived=0 ORDER BY name,id'));
 });
 router.post('/partners',async(req,res)=>{
  const input=contact.extend({name,branch:branchFields.optional()}).parse(req.body),id=randomUUID();
  await transaction(pool,async db=>{
   await db.execute('INSERT INTO partners(id,name,admin_name,admin_email,admin_phone) VALUES (?,?,?,?,?)',[id,input.name,input.admin_name,input.admin_email,input.admin_phone]);
   if(input.branch)await addBranch(db,id,input.branch);
   await audit(db,res.locals.user.id,'partner.created',id);
  });res.status(201).json({id});
 });
 router.post('/partner-outlets',async(req,res)=>{
  const body=branchFields.extend({partnerId:z.uuid()}).parse(req.body);
  const result=await transaction(pool,async db=>{
   const [partner]=await rows(db,'SELECT id FROM partners WHERE id=? AND archived=0 FOR UPDATE',[body.partnerId]);
   if(!partner)throw new HttpError(422,'invalid_partner','Choose an existing partner.');
   const branch=await addBranch(db,body.partnerId,body);await audit(db,res.locals.user.id,'outlet.created',branch.id,{partnerId:body.partnerId});return branch;
  });res.status(201).json(result);
 });
 router.get('/partners/:id',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);
  const [partner]=await rows(pool,'SELECT id,name,admin_name,admin_email,admin_phone FROM partners WHERE id=? AND archived=0',[id]);
  if(!partner)throw new HttpError(404,'missing','Partner unavailable.');
  const branches=await rows(pool,'SELECT id,name,address,code,active,admin_name,admin_email,admin_phone FROM outlets WHERE partner_id=? AND archived=0 ORDER BY name,id',[id]);
  res.json({...partner,branches});
 });
 router.post('/partners/:id/directory',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);
  const input=z.discriminatedUnion('action',[
   contact.extend({action:z.literal('edit'),name,branchId:z.uuid().optional(),address:z.string().trim().min(3).max(500).optional()}),
   z.object({action:z.literal('remove'),branchId:z.uuid().optional()})
  ]).parse(req.body);
  await transaction(pool,async db=>{
   const [partner]=await rows(db,'SELECT id FROM partners WHERE id=? AND archived=0 FOR UPDATE',[id]);
   if(!partner)throw new HttpError(404,'missing','Partner unavailable.');
   if(input.branchId&&!(await rows(db,'SELECT id FROM outlets WHERE id=? AND partner_id=? AND archived=0 FOR UPDATE',[input.branchId,id])).length)throw new HttpError(404,'missing','Branch unavailable.');
   if(input.action==='edit'){
    const fields=[input.name,input.admin_name,input.admin_email,input.admin_phone];
    if(input.branchId)await db.execute('UPDATE outlets SET name=?,admin_name=?,admin_email=?,admin_phone=?,address=COALESCE(?,address),revision=revision+1 WHERE id=?',[...fields,input.address??null,input.branchId]);
    else await db.execute('UPDATE partners SET name=?,admin_name=?,admin_email=?,admin_phone=? WHERE id=?',[...fields,id]);
   }else{
    await db.execute('UPDATE outlets SET archived=1,active=0,revision=revision+1 WHERE partner_id=? AND (? IS NULL OR id=?)',[id,input.branchId??null,input.branchId??null]);
    if(!input.branchId)await db.execute('UPDATE partners SET archived=1 WHERE id=?',[id]);
   }
   await audit(db,res.locals.user.id,'directory.'+input.action,input.branchId??id,{partnerId:id});
  });res.json({status:'saved'});
 });
 router.get('/partner-outlets',async(_req,res)=>res.json(await rows(pool,'SELECT o.id,o.name,o.address,o.code,o.active,o.partner_id,p.name AS partner_name FROM outlets o JOIN partners p ON p.id=o.partner_id WHERE o.archived=0 ORDER BY p.name,o.name')));
 router.get('/partner-invitations',async(_req,res)=>res.json(await rows(pool,"SELECT i.id,i.email,i.name,IF(i.state='pending' AND i.expires_at<=UTC_TIMESTAMP(3),'expired',i.state) state,i.expires_at,i.created_at FROM partner_invitations i ORDER BY created_at DESC LIMIT 200" )));
 router.get('/partner-memberships',async(_req,res)=>res.json(await rows(pool,`SELECT m.manages_business,u.id AS user_id,u.email,u.name,o.id AS outlet_id,o.name AS outlet_name,p.name AS partner_name,
  IF(o.phone_verified AND o.active AND NOT o.archived,o.phone,NULL) shop_phone,
  (SELECT GROUP_CONCAT(value ORDER BY value) FROM contacts WHERE user_id=u.id AND kind='phone') login_phones
  FROM memberships m JOIN users u ON u.id=m.user_id JOIN outlets o ON o.id=m.outlet_id JOIN partners p ON p.id=o.partner_id ORDER BY u.email,o.name`)));
 router.post('/partner-invitations',async(req,res)=>{
  const body=z.object({email:z.email().max(254),name:z.string().min(1).max(120),outletIds:z.array(z.uuid()).min(1).max(200),managesBusiness:z.boolean().default(false)}).parse(req.body);
  const email=body.email.toLowerCase(),id=randomUUID(),token=randomBytes(32).toString('hex');
  await transaction(pool,async db=>{
   const [user]=await rows(db,'SELECT role FROM users WHERE email=?',[email]);
   if(user&&user.role!=='partner')throw new HttpError(409,'account_review_required','This email belongs to a different account role. Review it before inviting.');
   await db.execute('INSERT INTO partner_invitations (id,email,name,token_hash,expires_at,created_by,manages_business) VALUES (?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 48 HOUR),?,?)',[id,email,body.name,hash(token),res.locals.user.id,body.managesBusiness]);
   for(const outletId of [...new Set(body.outletIds)].sort()){
    const [outlet]=await rows(db,'SELECT id FROM outlets WHERE id=? AND active=TRUE',[outletId]);
    if(!outlet)throw new HttpError(422,'invalid_outlet','Select active outlets only.');
    await db.execute('INSERT INTO invitation_outlets (invitation_id,outlet_id) VALUES (?,?)',[id,outletId]);
   }
   await enqueueMessage(db,`invitation:${id}`,'email',{to:email,template:'partner_invitation',url:`${process.env.APP_URL??'http://localhost:5173'}/invite/${token}`});
   await audit(db,res.locals.user.id,'partner.invited',id,{outletIds:body.outletIds});
  });res.status(201).json({id,status:'pending'});
 });
 router.post(['/partner-invitations/:id/link','/partner-invitations/:id/resend'],async(req,res)=>{
  const id=z.uuid().parse(req.params.id),resend=req.path.endsWith('/resend');
  if(resend)await limit(pool,'invite-resend:'+id,3,3600);
  const result=await transaction(pool,async db=>{
   const [invite]=await rows(db,"SELECT i.email,d.payload FROM partner_invitations i JOIN delivery_outbox d ON d.delivery_key=CONCAT('invitation:',i.id) WHERE i.id=? AND i.state='pending' AND i.expires_at>UTC_TIMESTAMP(3) FOR UPDATE",[id]);
   if(!invite?.payload.url)throw new HttpError(409,'inactive','Invitation unavailable. Refresh Team access.');
   const url=invite.payload.url;
   if(resend)await enqueueMessage(db,'invite-resend:'+id+':'+randomUUID(),'email',{to:invite.email,template:'partner_invitation',url});
   await audit(db,res.locals.user.id,resend?'partner.resent':'partner.link',id);
   return resend?{status:'queued'}:{url};
  });
  res.json(result);
 });
 router.post('/partner-invitations/:id/revoke',async(req,res)=>{
  const id=z.uuid().parse(req.params.id);const reason=z.string().min(3).max(255).parse(req.body.reason);
  await transaction(pool,async db=>{const [invite]=await rows(db,'SELECT state FROM partner_invitations WHERE id=? FOR UPDATE',[id]);if(!invite||invite.state!=='pending')throw new HttpError(409,'invalid_state','Only pending invitations can be revoked. Remove accepted branch access separately.');await db.execute("UPDATE partner_invitations SET state='revoked' WHERE id=?",[id]);await audit(db,res.locals.user.id,'partner.invitation_revoked',id,{reason})});res.json({status:'revoked'});
 });
 router.post('/partner-memberships/phone',async(req,res)=>{
  const actor=res.locals.user;
  if(!actor.staffAccess||!(Date.now()-new Date(actor.authenticated_at).getTime()<900000))
   throw new HttpError(403,'reauthenticate','Sign in with your administrator password before managing partner login numbers.');
  const {userId,outletId,phone,link}=z.object({userId:z.uuid(),outletId:z.uuid(),phone:z.string().regex(/^\+8801[3-9]\d{8}$/),link:z.boolean(),confirmed:z.literal(true)}).strict().parse(req.body);
  await transaction(pool,async db=>{
   const [member]=await rows(db,`SELECT o.phone,o.phone_verified,o.active,o.archived FROM memberships m
    JOIN outlets o ON o.id=m.outlet_id JOIN users u ON u.id=m.user_id
    WHERE m.user_id=? AND m.outlet_id=? AND u.role='partner' FOR UPDATE`,[userId,outletId]);
   if(!member)throw new HttpError(409,'missing','Branch membership changed. Reload the team.');
   if(link){
    if(!member.active||member.archived||!member.phone_verified||member.phone!==phone)
     throw new HttpError(409,'changed','Verify the current branch number first.');
    if((await rows(db,"SELECT id FROM contacts WHERE kind='phone' AND user_id=? FOR UPDATE",[userId])).length)
     throw new HttpError(409,'linked','This partner already has a login number. Review it before linking another.');
    try{
     await db.execute("INSERT INTO contacts (id,user_id,kind,value,verified_at) VALUES (?,?,'phone',?,UTC_TIMESTAMP(3))",[randomUUID(),userId,phone]);
    }catch(e:any){
     if(e.code==='ER_DUP_ENTRY')throw new HttpError(409,'taken','This number belongs to another account.');
     throw e;
    }
   }else{
    const [result]=await db.execute<import('mysql2/promise').ResultSetHeader>("DELETE FROM contacts WHERE user_id=? AND kind='phone' AND value=?",[userId,phone]);
    if(!result.affectedRows)throw new HttpError(409,'changed','Number already unlinked.');
    await db.execute("DELETE FROM sessions WHERE user_id=? AND auth_channel='phone'",[userId]);
   }
   await db.execute("UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE email=? AND consumed_at IS NULL",[phone]);
   await audit(db,actor.id,link?'partner.phone_linked':'partner.phone_unlinked',userId,{outletId,lastFour:phone.slice(-4)});
  });
  res.json({linked:link});
 });
 router.post('/partner-memberships/manager',async(req,res)=>{
  const body=z.object({userId:z.uuid(),outletId:z.uuid(),enabled:z.boolean(),reason:z.string().trim().min(3).max(255)}).strict().parse(req.body);
  await transaction(pool,async db=>{
   const [member]=await rows(db,'SELECT user_id FROM memberships WHERE user_id=? AND outlet_id=? FOR UPDATE',[body.userId,body.outletId]);
   if(!member)throw new HttpError(409,'missing','The membership changed. Reload the team.');
   await db.execute('UPDATE memberships SET manages_business=? WHERE user_id=? AND outlet_id=?',[body.enabled,body.userId,body.outletId]);
   await audit(db,res.locals.user.id,'partner.manager',body.userId,body);
  });
  res.json({status:'saved'});
 });
 router.post('/partner-memberships/remove',async(req,res)=>{
  const body=z.object({userId:z.uuid(),outletId:z.uuid(),reason:z.string().min(3).max(255)}).parse(req.body);
  await transaction(pool,async db=>{
   const invites=await rows(db,"SELECT i.id FROM partner_invitations i JOIN invitation_outlets io ON io.invitation_id=i.id JOIN users u ON u.email=i.email WHERE u.id=? AND io.outlet_id=? AND i.state='pending' ORDER BY i.id FOR UPDATE",[body.userId,body.outletId]);
   for(const invite of invites)await db.execute("UPDATE partner_invitations SET state='revoked' WHERE id=?",[invite.id]);
   await db.execute('DELETE FROM memberships WHERE user_id=? AND outlet_id=?',[body.userId,body.outletId]);await db.execute('DELETE FROM sessions WHERE user_id=?',[body.userId]);await audit(db,res.locals.user.id,'partner.access_removed',body.userId,{outletId:body.outletId,reason:body.reason})});res.json({status:'removed'});
 });
 return router;
}
