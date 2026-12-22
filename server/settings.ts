import {owner} from './staff.js';
import {enabled,allowed,provider,broadDelivery} from './transports.js';
import {enqueue} from './deliveries.js';
import {randomUUID} from 'node:crypto';
import {checkSettings,settings} from './provider-check.js';
import {z} from 'zod';
import {Router} from 'express';
import type {Pool} from 'mysql2/promise';
import {encrypt} from './mfa.js';
import {audit,limit} from './security.js';
import {HttpError,rows,transaction,type Database} from './sql.js';

export async function saveSettings(db:Database,actor:string,input:unknown){
 const {channel,revision,secret,...configuration}=settings.parse(input);
 await db.execute("INSERT INTO delivery_settings(channel,configuration) VALUES (?,JSON_OBJECT()) ON DUPLICATE KEY UPDATE channel=channel",[channel]);
 const [current]=await rows(db,'SELECT revision,encrypted_secret FROM delivery_settings WHERE channel=? FOR UPDATE',[channel]);
 if(current.revision!==revision)throw new HttpError(409,'stale_settings','Settings changed. Reload before saving.');
 if(!secret&&!current.encrypted_secret)throw new HttpError(422,'secret_required','Enter a Test credential for initial setup.');
 let encrypted=current.encrypted_secret;
 if(secret){
  try{encrypted=encrypt(secret)}
  catch{throw new HttpError(503,'encryption_key','Check TEST_ENCRYPTION_KEY in the worker. Restore the original 64-character hexadecimal key before saving credentials.')}
 }
 await db.execute('UPDATE delivery_settings SET configuration=?,encrypted_secret=?,revision=revision+1 WHERE channel=?',[JSON.stringify(configuration),encrypted,channel]);
 await audit(db,actor,'delivery.settings',channel,{revision:revision+1,credentialChanged:!!secret});
 return {channel,revision:revision+1,configured:true,...configuration};
}

export function settingsRouter(pool:Pool){
 const router=Router();
 async function canManage(superUser:boolean){
  if(superUser)return true;
  if(enabled('email')||enabled('sms'))return false;
  // Older Test installations can configure local previews before owner setup.
  const owners=await rows(pool,"SELECT id FROM users WHERE email=? AND role='admin' LIMIT 1",[owner]);
  return owners.length===0;
 }
 router.get('/delivery-settings/access',async(_req,res)=>{
  const superUser=!!res.locals.user.superUser,staff=!!res.locals.user.staffAccess;
  res.json({broad:{email:broadDelivery('email'),sms:broadDelivery('sms')},superUser,staff,manage:await canManage(staff),email:enabled('email'),sms:enabled('sms'),
   keyReady:/^[a-f0-9]{64}$/.test(process.env.TEST_ENCRYPTION_KEY??'')});
 });
 router.get('/delivery-settings',async(_req,res)=>{
  const items=await rows(pool,'SELECT channel,revision,configuration,encrypted_secret IS NOT NULL AS configured FROM delivery_settings');
  res.json(items.map(({channel,revision,configuration,configured})=>({channel,revision,...configuration,configured:!!configured})));
 });
 router.post(['/delivery-settings','/delivery-settings/provider','/delivery-settings/check','/delivery-settings/sample'],async(_req,res,next)=>{
  const actor=res.locals.user;
  if(!await canManage(actor.staffAccess))throw new HttpError(403,'owner_only','Sign in with an administrator password to change settings.');
  const age=Date.now()-new Date(actor.authenticated_at).getTime();
  if(!Number.isFinite(age)||age>900000)throw new HttpError(403,'reauthenticate','Sign in again to manage credentials.');
  await limit(pool,'delivery-settings:'+actor.id,20,3600);
  next();
 });
 router.post('/delivery-settings/provider',async(req,res)=>{
  const {channel,to}=z.object({channel:z.enum(['email','sms']),to:z.string().trim().min(1).max(254).optional()}).strict().parse(req.body);
  if(!res.locals.user.staffAccess||!enabled(channel))throw new HttpError(403,'disabled','Use administrator password sign-in and set '+channel.toUpperCase()+'_DELIVERY_MODE=allowlist with APP_MODE=test in the worker.');
  if(to&&!allowed(channel,to))throw new HttpError(422,'recipient','Use a recipient on the server allowlist.');
  await audit(pool,res.locals.user.id,to?'provider.sample':'provider.check',channel);
  if(!to)return res.json({message:await provider(pool,channel)});
  await enqueue(pool,'provider-test:'+randomUUID(),channel,{to,template:'delivery_test',message:'Hosting.com campaign delivery test.'});
  res.json({message:'Queued for '+to+'. Check Deliveries for the result.'});
 });
 router.post('/delivery-settings/sample',async(req,res)=>{
  const {sampleId,...input}=z.object({sampleId:z.uuid()}).passthrough().parse(req.body);
  res.json(await transaction(pool,db=>checkSettings(db,res.locals.user.id,input,sampleId)));
 });
 router.post('/delivery-settings/check',async(req,res)=>{
  res.json(await transaction(pool,db=>checkSettings(db,res.locals.user.id,req.body)));
 });
 router.post('/delivery-settings',async(req,res)=>{
  res.json(await transaction(pool,db=>saveSettings(db,res.locals.user.id,req.body)));
 });
 return router;
}
