import {AdminTable,Modal} from './AdminTable';
import {Status} from './AdminShared';
import {useEffect,useState} from 'react';

type Api=(path:string,body?:unknown)=>Promise<any>;
type Job={recipient?:string,subject:string,transport:string,id:string,kind:string,state:string,attempts:number,next_run:string,lease_until:string,
 created_at:string,last_error:string|null,reference:string|null,refund_sync:string|null};
type Attempt={attempt_no:number,started_at:string,outcome:string,http_status:number|null,retry_at:string|null};
const date=(value:string)=>new Date(value).toLocaleString();

function Delivery({job,api,refresh}:{job:Job,api:Api,refresh:()=>void}){
 const [history,setHistory]=useState<Attempt[]|null>(null);
 const [reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function request(resend=false){
  setBusy(true);setError('');
  try{
   const path='/admin/deliveries/'+job.id;
   if(resend){await api(path+'/resend',{reason});refresh()}
   else setHistory(history?null:await api(path+'/attempts'));
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <article className="history wrap">
  <strong>{job.kind==='upmind'?'Upmind':job.kind.toUpperCase()} · {job.state==='delivered'&&job.transport!=='Local'?'Provider accepted':job.state}</strong>
  <p>{job.transport} · {job.recipient} · {job.subject}</p>
  <p>{job.reference??job.id}</p>
  <p>{date(job.created_at)} · {job.attempts} of 8 attempts</p>
  {job.state==='pending'&&<p>Next run {date(job.next_run)}</p>}
  {job.state==='leased'&&<p>Lease ends {date(job.lease_until)}</p>}
  {job.last_error&&<p className="error">{job.last_error}</p>}
  {job.refund_sync&&<p>Refund restriction · {job.refund_sync}{job.refund_sync==='failed'?' — contact billing support':''}</p>}
  <button className="quiet" disabled={busy} aria-expanded={!!history} onClick={()=>request()}>{history?'Hide attempts':'View attempts'}</button>
  {history&&(history.length?<ol>{history.map((a,i)=><li key={i}>{date(a.started_at)} · Attempt {a.attempt_no} · {a.outcome}
   {a.http_status&&' HTTP '+a.http_status}{a.retry_at&&' · Retry '+date(a.retry_at)}</li>)}</ol>:<p>No recorded attempts.</p>)}
  {job.last_error?.startsWith('BulkSMSBD 1032')&&<p>Ask BulkSMSBD to approve this server’s public outbound IP. Retry only after approval.</p>}
  {(job.state==='failed'||(job.state==='pending'&&job.kind==='sms'&&job.last_error?.startsWith('BulkSMSBD 1032')&&job.subject.includes('manual voucher')))&&!/login otp|verify phone|verify shop phone|partner invitation/i.test(job.subject)&&<>
   <label>Resend reason<input maxLength={255} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <button disabled={busy||reason.trim().length<3} onClick={()=>request(true)}>Retry delivery</button>
  </>}
  {error&&<p role="alert">{error}</p>}
 </article>
}

export function Deliveries({api}:{api:Api}){
 const [state,setState]=useState('all'),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
 const [data,setData]=useState<{jobs:Job[],more:boolean}|null>(null);
 const [open,setOpen]=useState<Job|null>(null);
 const [message,setMessage]=useState('');
 useEffect(()=>{
  let active=true;
  setData(null);
  api(`/admin/deliveries?state=${state}&page=${page}`).then(result=>{if(active)setData(result)})
   .catch(e=>{if(active)setMessage(e.message)});
  return ()=>{active=false};
 },[api,state,page,revision]);
 function refresh(message=''){setMessage(message);setRevision(n=>n+1)}
 return <>
  <p>External submission confirms provider acceptance only. Callback delivery alone cannot confirm a refund restriction.</p>
  <label>Delivery status<select value={state} onChange={e=>{setPage(1);setState(e.target.value);setMessage('')}}>
   {['all','failed','pending','leased','delivered'].map(value=><option key={value}>{value}</option>)}
  </select></label>
  <button onClick={async()=>{setMessage('Processing…');try{const result=await api('/admin/deliveries/process',{});refresh('Processed '+result.processed+' due deliveries.')}catch(e){setMessage((e as Error).message)}}}>Process pending deliveries</button>
  <button className="quiet" onClick={()=>refresh()}>Refresh deliveries</button>
  <p role="status">{message||(!data?'Loading…':!data.jobs.length?'No matching deliveries.':'')}</p>
  <AdminTable title="Deliveries" rows={data?.jobs??[]} loading={!data} columns={['Channel','Recipient','Subject','Created','Attempts','Status'].map(label=>({label}))}
   cells={job=>[job.kind==='upmind'?'Upmind':job.kind.toUpperCase()+' · '+job.transport,job.recipient??'—',job.subject,date(job.created_at),job.attempts+' of 8',<Status value={job.state==='delivered'&&job.transport!=='Local'?'provider_accepted':job.state}/>]} select={setOpen}/>
  {open&&<Modal title="Delivery details" close={()=>setOpen(null)}><Delivery job={open} api={api} refresh={()=>{setOpen(null);refresh('Delivery queued.')}}/></Modal>}
  <button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
  <span> Page {page} </span>
  <button disabled={!data?.more} onClick={()=>setPage(page+1)}>Next</button>
 </>
}
