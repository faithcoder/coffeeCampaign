import {useEffect,useState} from 'react';
type Api=(path:string,body?:unknown)=>Promise<any>;
type Config={channel:'email'|'sms';revision:number;configured:boolean;sender:string;host?:string;port?:number;tls?:string;username?:string;endpoint?:string;provider?:string};
const defaults:Config[]=[
 {channel:'email',revision:0,configured:false,sender:'',host:'',port:587,tls:'STARTTLS',username:''},
 {channel:'sms',revision:0,configured:false,sender:'',provider:''}
];

function Channel({config,api}:{config:Config;api:Api}){
 const [saved,setSaved]=useState(config),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const email=saved.channel==='email';
 const [dirty,setDirty]=useState(false);
 async function sample(){
  setBusy(true);setMessage('');
  try{
   await api('/admin/delivery-settings/sample',{channel:saved.channel,revision:saved.revision,sampleId:crypto.randomUUID()});
   setMessage('Sample '+(email?'email':'SMS')+' queued for the Test Inbox. No provider contacted.');
  }catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
 }
 async function check(){
  setBusy(true);setMessage('');
  try{
   const result=await api('/admin/delivery-settings/check',{channel:saved.channel,revision:saved.revision});
   setMessage('Saved '+(email?'email':'SMS')+' credential opened. Sample sign-in message prepared locally ('+result.length+' characters). No provider contacted.');
  }catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
 }
 return <article className="history">
  <h3>{email?'SMTP email':'SMS gateway'}</h3>
  <form inert={busy} onChange={()=>{setDirty(true);setMessage('')}} autoComplete="off" onSubmit={async e=>{
   e.preventDefault();
   const form=e.currentTarget,fields=new FormData(form);
   const data={channel:saved.channel,revision:saved.revision,secret:fields.get('secret'),sender:fields.get('sender'),
    ...(email?{host:fields.get('host'),port:Number(fields.get('port')),tls:fields.get('tls'),username:fields.get('username')}:{provider:fields.get('provider'),endpoint:fields.get('endpoint')})};
   setBusy(true);setMessage('');
   try{
    setSaved(await api('/admin/delivery-settings',data));
    (form.elements.namedItem('secret') as HTMLInputElement).value='';
    setDirty(false);setMessage('Saved for Test. External delivery stays off.');
   }catch(error){setMessage((error as Error).message)}finally{setBusy(false)}
  }}>
   {email?<>
    <label>SMTP host<input name="host" required defaultValue={saved.host} placeholder="mail.example.test"/></label>
    <div className="coordinateFields">
     <label>Port<input name="port" type="number" required min="1" max="65535" defaultValue={saved.port}/></label>
     <label>Encryption<select name="tls" defaultValue={saved.tls}><option>STARTTLS</option><option>TLS</option></select></label>
    </div>
    <label>Username<input name="username" required defaultValue={saved.username}/></label>
   </>:<><label>SMS provider<input name="provider" required defaultValue={saved.provider}/></label>
   <label>Gateway endpoint (optional)<input type="url" name="endpoint" placeholder="https://gateway.example.test/messages" defaultValue={saved.endpoint}/></label>
   <small>HTTPS only. Keep credentials and query parameters out of the URL.</small></>}
   <label>{email?'Sender email':'Sender ID'}<input type={email?'email':'text'} name="sender" required defaultValue={saved.sender}/></label>
   <label>{email?'SMTP password':'SMS API key'}<input name="secret" type="password" autoComplete="new-password" required={!saved.configured} placeholder={saved.configured?'Saved · leave blank to keep':'Test credential only'}/></label>
   <button disabled={busy}>Save {email?'email':'SMS'} settings</button>
   {saved.configured&&<button type="button" className="quiet" disabled={busy||dirty} onClick={check}>Check saved {email?'email':'SMS'} locally</button>}
   {saved.configured&&<button type="button" className="quiet" disabled={busy||dirty} onClick={sample}>Queue sample {email?'email':'SMS'}</button>}
   <p role="status">{message}</p>
  </form>
 </article>
}

export function DeliverySettings({api}:{api:Api}){
 const [items,setItems]=useState<Config[]>(),[error,setError]=useState('');
 useEffect(()=>{api('/admin/delivery-settings').then(setItems).catch(e=>setError(e.message))},[api]);
 return <>
  <p>Use fictional credentials only. Test messages stay in the local inbox. These settings cannot connect to external providers.</p>
  {error&&<p role="alert">{error}</p>}
  {items&&defaults.map(d=><Channel key={d.channel} config={items.find(i=>i.channel===d.channel)??d} api={api}/>)}
  <details><summary>Example messages</summary>
   <p>Voucher ready · Check Integrations for the email sender. The Test Inbox version includes the coupon code and sign-in link.</p>
   <Templates api={api}/>
  </details>
 </>
}

type Template={name:string,label:string,channel:string,body:string,original:string,required:string[],preview:string,revision:number};
function Templates({api}:{api:Api}){
 const [items,setItems]=useState<Template[]>([]),[error,setError]=useState('');
 const [index,setIndex]=useState(0);
 useEffect(()=>{api('/admin/templates').then(setItems).catch(e=>setError(e.message))},[api]);
 if(error)return <p role="alert">{error}</p>;
 if(!items.length)return <p>Loading templates…</p>;
 return <>
  <label>Message template<select value={index} onChange={e=>setIndex(Number(e.target.value))}>
   {items.map((item,i)=><option key={item.name} value={i}>{item.label}</option>)}
  </select></label>
  <TemplateEditor key={items[index].name} item={items[index]} api={api}
   update={saved=>setItems(previous=>previous.map(t=>t.name===saved.name?saved:t))}/>
 </>
}

function TemplateEditor({api,item,update}:{api:Api,item:Template,update:(t:Template)=>void}){
 const [body,setBody]=useState(item.body),[preview,setPreview]=useState(item.preview);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 function change(text:string){setBody(text);setPreview('');setMessage('')}
 async function submit(save:boolean){
  setBusy(true);setMessage('');
  try{
   const response=await api('/admin/templates/'+item.name+(save?'':'/preview'),save?{body,revision:item.revision}:{body});
   setPreview(response.preview);
   if(save){
    update({...item,...response});setBody(response.body);
    setMessage('Saved for future Test messages. Queued messages keep their original text.');
   }
  }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
 }
 return <article className="history wrap">
  <p>{item.channel.toUpperCase()} · Revision {item.revision}</p>
  <p>Include each placeholder once. {item.required.join(' ')}</p>
  <label>Message text<textarea rows={5} style={{width:'100%',font:'inherit'}} value={body} maxLength={1000} disabled={busy} onChange={e=>change(e.target.value)}/></label>
  <button className="quiet" disabled={busy} onClick={()=>change(item.original)}>Use default text</button>
  <button className="quiet" disabled={busy||!body.trim()} onClick={()=>submit(false)}>Preview with sample data</button>
  {preview&&<div className="summary" role="status"><strong>Local preview</strong><p style={{whiteSpace:'pre-wrap'}}>{preview}</p></div>}
  <button disabled={busy||!preview||item.body===body} onClick={()=>submit(true)}>Save template</button>
  <p role="status">{message}</p>
 </article>
}
