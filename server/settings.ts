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
 const encrypted=secret?encrypt(secret):current.encrypted_secret;
 await db.execute('UPDATE delivery_settings SET configuration=?,encrypted_secret=?,revision=revision+1 WHERE channel=?',[JSON.stringify(configuration),encrypted,channel]);
 await audit(db,actor,'delivery.settings',channel,{revision:revision+1,credentialChanged:!!secret});
 return {channel,revision:revision+1,configured:true,...configuration};
}

export function settingsRouter(pool:Pool){
 const router=Router();
 router.get('/delivery-settings',async(_req,res)=>{
  const items=await rows(pool,'SELECT channel,revision,configuration,encrypted_secret IS NOT NULL AS configured FROM delivery_settings');
  res.json(items.map(({channel,revision,configuration,configured})=>({channel,revision,...configuration,configured:!!configured})));
 });
 router.post(['/delivery-settings','/delivery-settings/check','/delivery-settings/sample'],async(_req,res,next)=>{
  const actor=res.locals.user;
  const age=Date.now()-new Date(actor.authenticated_at).getTime();
  if(!Number.isFinite(age)||age>900000)throw new HttpError(403,'reauthenticate','Sign in again to manage credentials.');
  await limit(pool,'delivery-settings:'+actor.id,20,3600);
  next();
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
