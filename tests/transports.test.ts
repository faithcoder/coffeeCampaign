import test from 'node:test';
import assert from 'node:assert/strict';
import {allowed,bulk,normalize} from '../server/transports.js';

test('Test delivery requires explicit approval and a single destination',()=>{
 process.env.APP_MODE='test';
 process.env.TEST_SMS_ALLOWLIST='01712345678';
 process.env.SMS_DELIVERY_MODE='local';
 assert.equal(allowed('sms','+8801712345678'),false);
 process.env.SMS_DELIVERY_MODE='allowlist';
 assert.equal(allowed('sms','+8801712345678'),true);
 assert.equal(allowed('sms','01712345678,01812345678'),false);
 assert.equal(normalize('email','one@example.org,two@example.org'),'');
 assert.equal(normalize('email','admin@example.test'),'');
});
test('BulkSMSBD form, error, and balance responses',async t=>{
 let result:any={response_code:202};
 const fake=t.mock.method(globalThis,'fetch',async()=>Response.json(result));
 const message='Your Hosting.com OTP is 123456';
 assert.equal(await bulk('dummy','Hosting.com','01712345678',message),'SMS submitted');
 const [url,opts]=fake.mock.calls[0].arguments;
 assert.ok(opts?.body instanceof URLSearchParams);
 assert.equal(url,'https://bulksmsbd.net/api/smsapi');
 assert.equal(opts.method,'POST');
 assert.equal(opts.body.get('message'),message);
 assert.equal(opts.body.get('number'),'8801712345678');
 result={response_code:1032};
 await assert.rejects(bulk('dummy','Hosting.com','01712345678',message),/whitelisted/);
 result={balance:'25.00'};
 assert.equal(await bulk('dummy','Hosting.com'),'Balance 25.00');
});

test('SMTP requires the pinned host and approved single mailbox',async t=>{
 const {default:mailer}=await import('nodemailer');
 const {provider}=await import('../server/transports.js');
 const {encrypt}=await import('../server/mfa.js');
 process.env.TEST_ENCRYPTION_KEY='1'.repeat(64);
 process.env.APP_MODE='test';
 process.env.EMAIL_DELIVERY_MODE='allowlist';
 process.env.TEST_SMTP_HOST='mail.example.org';
 process.env.TEST_EMAIL_ALLOWLIST='recipient@example.org';
 const configuration={host:'mail.example.org',username:'demo@example.org',sender:'demo@example.org',port:587,tls:'STARTTLS'};
 const db:any={execute:async()=>[[{configuration,encrypted_secret:encrypt('dummy')}],[]]};
 const sendMail=t.mock.fn(async()=>({accepted:['recipient@example.org']}));
 const mock=t.mock.method(mailer,'createTransport',()=>({sendMail,verify:async()=>true}));
 await assert.rejects(provider(db,'email',{to:'other@example.org'}));
 assert.equal(mock.mock.calls.length,0);
 await provider(db,'email',{to:'recipient@example.org',message:'test'});
 assert.equal(sendMail.mock.calls.length,1);
 configuration.host='unexpected.example.org';
 await assert.rejects(provider(db,'email'),/SMTP host/);
});
