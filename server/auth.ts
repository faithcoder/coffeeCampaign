import {owner,credentials,authenticateStaff} from './staff.js';
import {localAdminAllowed,demoEmail,testAdminOtpOnly} from './local-admin.js';
import {enqueue} from './deliveries.js';
import {enqueueMessage} from './templates.js';
import {decrypt,verifyTotp} from './mfa.js';
import {Router,type Request,type Response,type NextFunction} from 'express';
import {randomBytes,randomInt,randomUUID} from 'node:crypto';
import type {Pool} from 'mysql2/promise';
import {z} from 'zod';
import {rows,transaction,HttpError} from './sql.js';
import {hash,otpHash,limit,audit} from './security.js';

import {normalizePhone,otpMatches} from './contacts.js';
export type Identity={id:string;role:string;name:string;email:string;csrf:string};

async function createSession(db:import('./sql.js').Database,req:Request,userId:string,channel:'email'|'phone'|'local_admin',otpOnly=false,superUser=false){
   if(req.cookies.campaign_test_session)await db.execute('DELETE FROM sessions WHERE token_hash=?',[hash(req.cookies.campaign_test_session)]);
   // The prefix is included in the stored hash so it cannot be stripped.
   const token=(superUser?'owner-':otpOnly?'test-otp-':'')+randomBytes(32).toString('hex'),csrf=randomBytes(32).toString('hex');
   await db.execute('INSERT INTO sessions (token_hash,user_id,csrf_token,expires_at,auth_channel) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 8 HOUR),?)',[hash(token),userId,csrf,channel]);
   return {token,csrf};
}
function sendSession(res:Response,result:{token:string;csrf:string}){
  res.cookie('campaign_test_session',result.token,{httpOnly:true,sameSite:'strict',secure:process.env.APP_URL?.startsWith('https:')??false,maxAge:8*3600000,path:'/'}).json({status:'verified',csrf:result.csrf});
}

export function authRouter(pool:Pool){
 const router=Router();
 router.post('/password',async(req,res)=>{
  const {email,password,superLogin}=credentials.extend({superLogin:z.boolean()}).parse(req.body);
  await limit(pool,'password:ip:'+res.locals.ip,30,600);
  await limit(pool,'password:user:'+email,10,600);
  const userId=await authenticateStaff(pool,email,password);
  if(superLogin!==(email===owner))throw new HttpError(401,'invalid_login','Check your sign-in page.');
  if(!superLogin){
   const session=await transaction(pool,async db=>{
    await audit(db,userId,'admin.password_login',userId);
    return createSession(db,req,userId,'email');
   });
   return sendSession(res,session);
  }
  await limit(pool,'owner:otp:'+email,1,60);
  const id=randomUUID(),code=String(randomInt(100000,1000000));
  await transaction(pool,async db=>{
   await db.execute("UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE email=? AND consumed_at IS NULL",[email]);
   await db.execute("INSERT INTO otp_challenges (id,email,digest,expires_at,channel) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE),'email')",[id,email,otpHash('owner:'+id,code)]);
   await enqueue(db,'otp:'+id,'email',{to:email,template:'login_otp',code,message:'Your Hosting.com administrator code is '+code+'. It expires in five minutes.'});
  });
  res.json({challengeId:id});
 });
 router.get('/local-admin', (req,res)=>{res.json({enabled:localAdminAllowed(req)})});
 router.post('/local-admin',async(req,res)=>{
  if(!localAdminAllowed(req)||!req.is('application/json'))throw new HttpError(403,'disabled','Local sign-in is disabled.');
  z.object({email:z.literal(demoEmail)}).strict().parse(req.body);
  const result=await transaction(pool,async db=>{
   const [user]=await rows(db,"SELECT id FROM users WHERE role='admin' AND email=? FOR UPDATE",[demoEmail]);
   if(!user)throw new HttpError(403,'unavailable','The demo administrator is unavailable.');
   await audit(db,user.id,'admin.local_sign_in',user.id);
   return createSession(db,req,user.id,'local_admin');
  });
  sendSession(res,result);
 });
 router.post('/request',async(req,res)=>{
  const input=z.object({email:z.string().max(254).optional(),contact:z.string().max(254).optional(),invitationToken:z.string().regex(/^[a-f0-9]{64}$/).optional()}).parse(req.body);
  const raw=(input.contact??input.email??'').trim();const channel=raw.includes('@')?'email':'phone';
  const contact=channel==='email'?z.email().max(254).parse(raw).toLowerCase():normalizePhone(raw);
  await limit(pool,`otp:ip:${res.locals.ip}`,10,600);await limit(pool,`otp:contact:${contact}`,1,60);
  const id=randomUUID(),code=String(randomInt(100000,1000000));
  await transaction(pool,async db=>{
   let invitationId:string|null=null;let allowed=false;
   if(input.invitationToken&&channel==='email'){
    const [invite]=await rows(db,"SELECT * FROM partner_invitations WHERE token_hash=? AND email=? AND state='pending' AND expires_at>UTC_TIMESTAMP(3)",[hash(input.invitationToken),contact]);
    const [existing]=await rows(db,'SELECT role FROM users WHERE email=?',[contact]);
    if(invite&&(!existing||existing.role==='partner')){invitationId=invite.id;allowed=true;}
   }else if(!input.invitationToken){
    const users=channel==='email'
     ?await rows(db,"SELECT u.id FROM users u WHERE email=? AND (role<>'admin' OR ?=1 OR EXISTS(SELECT 1 FROM admin_mfa WHERE user_id=u.id))",[contact,Number(testAdminOtpOnly(contact))])
     :await rows(db,"SELECT u.id FROM users u JOIN contacts c ON c.user_id=u.id WHERE c.kind='phone' AND c.value=? AND u.role<>'admin'",[contact]);
    allowed=users.length>0&&contact!==owner;
   }
   if(allowed){await db.execute('INSERT INTO otp_challenges (id,email,digest,expires_at,channel,invitation_id) VALUES (?,?,?,DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 5 MINUTE),?,?)',[id,contact,otpHash(id,code),channel,invitationId]);await enqueueMessage(db,`otp:${id}`,channel==='email'?'email':'sms',{to:contact,template:'login_otp',code});}
  });
  res.json({status:'accepted',challengeId:id,...(testAdminOtpOnly(contact)?{testOtpOnly:true}:{}),message:'If the account is eligible, a code will be sent.'});
 });
 router.post('/verify',async(req,res)=>{
  const body=z.object({challengeId:z.uuid(),code:z.string().regex(/^\d{6}$/),mfaCode:z.string().optional()}).parse(req.body);
  await limit(pool,`verify:${res.locals.ip}`,30,600);
  const result=await transaction(pool,async db=>{
   const [otp]=await rows(db,'SELECT * FROM otp_challenges WHERE id=? FOR UPDATE',[body.challengeId]);
   if(!otp||otp.consumed_at||new Date(otp.expires_at).getTime()<=Date.now()||otp.attempts>=5)return null;
   await db.execute('UPDATE otp_challenges SET attempts=attempts+1 WHERE id=?',[otp.id]);
   const superUser=otp.channel==='email'&&otp.email===owner&&!otp.invitation_id;
   if(!otpMatches(superUser?'owner:'+otp.id:otp.id,body.code,otp.digest))return null;
   if(otp.invitation_id){
    const [invite]=await rows(db,"SELECT * FROM partner_invitations WHERE id=? AND state='pending' AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE",[otp.invitation_id]);
    if(!invite||invite.email!==otp.email||otp.channel!=='email')return null;
    const available=await rows(db,'SELECT o.id FROM invitation_outlets io JOIN outlets o ON o.id=io.outlet_id WHERE io.invitation_id=? AND o.archived=0 LIMIT 1 LOCK IN SHARE MODE',[invite.id]);
    if(!available.length)return null;
    await db.execute("INSERT INTO users (id,email,name,role) VALUES (?,?,?,'partner') ON DUPLICATE KEY UPDATE id=id",[randomUUID(),invite.email,invite.name]);
    const [partner]=await rows(db,'SELECT id,role FROM users WHERE email=? FOR UPDATE',[invite.email]);
    if(partner.role!=='partner')return null;
    await db.execute('INSERT IGNORE INTO memberships (user_id,outlet_id) SELECT ?,io.outlet_id FROM invitation_outlets io JOIN outlets o ON o.id=io.outlet_id AND o.archived=0 WHERE io.invitation_id=?',[partner.id,invite.id]);
    if(invite.manages_business)await db.execute('UPDATE memberships m JOIN invitation_outlets io ON io.outlet_id=m.outlet_id JOIN outlets o ON o.id=m.outlet_id SET m.manages_business=1 WHERE m.user_id=? AND io.invitation_id=? AND o.archived=0',[partner.id,invite.id]);
    await db.execute("UPDATE partner_invitations SET state='accepted',accepted_by=? WHERE id=?",[partner.id,invite.id]);
    await audit(db,partner.id,'partner.invitation_accepted',invite.id);
   }
   const [user]=otp.channel==='phone'
    ?await rows(db,"SELECT u.* FROM users u JOIN contacts c ON c.user_id=u.id WHERE c.kind='phone' AND c.value=? AND u.role<>'admin'",[otp.email])
    :await rows(db,'SELECT * FROM users WHERE email=?',[otp.email]);
   if(!user)return null;
   const otpOnly=user.role==='admin'&&otp.channel==='email'&&testAdminOtpOnly(user.email);
   if(otpOnly)await audit(db,user.id,'admin.test_email_otp',user.id);
   if(superUser){
    if(user.role!=='admin'||user.email!==owner)return null;
    await audit(db,user.id,'owner.sign_in',user.id);
   }else if(user.role==='admin'&&!otpOnly){
    const [mfa]=await rows(db,'SELECT * FROM admin_mfa WHERE user_id=? FOR UPDATE',[user.id]);if(!mfa)return null;
    const step=verifyTotp(decrypt(mfa.secret_encrypted),body.mfaCode??'',Number(mfa.last_step));if(step===null)return null;
    await db.execute('UPDATE admin_mfa SET last_step=? WHERE user_id=?',[step,user.id]);
   }
   await db.execute('UPDATE otp_challenges SET consumed_at=UTC_TIMESTAMP(3) WHERE id=?',[otp.id]);
   if(otp.channel==='email')await db.execute("INSERT IGNORE INTO contacts (id,user_id,kind,value,verified_at) VALUES (?,?,'email',?,UTC_TIMESTAMP(3))",[randomUUID(),user.id,otp.email]);
   return createSession(db,req,user.id,otp.channel,otpOnly,superUser);
  },'read committed');
  if(!result)throw new HttpError(401,'invalid_otp','Invalid or expired code.');
  sendSession(res,result);
 });
 return router;
}
export function requireSession(pool:Pool){return async(req:Request,res:Response,next:NextFunction)=>{
 const token=req.cookies.campaign_test_session;
 if(typeof token!=='string')throw new HttpError(401,'authentication_required','Sign in to continue.');
 const [user]=await rows(pool,'SELECT u.*,s.csrf_token,s.auth_channel,s.authenticated_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=? AND expires_at>UTC_TIMESTAMP(3)',[hash(token)]);
 if(!user||(token.startsWith('test-otp-')&&(!testAdminOtpOnly(user.email)||user.role!=='admin'))||
    (user.auth_channel==='local_admin'&&(!localAdminAllowed(req)||user.role!=='admin'||user.email!==demoEmail)))
  throw new HttpError(401,'authentication_required','Your session has expired.');
 res.locals.user={...user,superUser:token.startsWith('owner-')&&user.role==='admin'&&user.email===owner,csrf:user.csrf_token};
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.get('X-CSRF-Token')!==user.csrf_token)throw new HttpError(403,'csrf_failed','Refresh the page and try again.');
 next();
}}
