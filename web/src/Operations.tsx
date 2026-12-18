import {useEffect,useState} from 'react';
import {type Api,clean,date,money} from './AdminShared';
import {AdminTable,Facts,Modal} from './AdminTable';

export function Integrations({api}:{api:Api}){
 const [data,set]=useState<any>(),[error,fail]=useState('');
 useEffect(()=>{api('/admin/integrations').then(set).catch(e=>fail(e.message))},[api]);
 if(!data)return <p role="status">{error||'Loading integration status…'}</p>;
 return <div className="panel padded">
  <h2>Upmind v1</h2>
  <Facts items={[[ 'Workspace','Test only'],['Issuance','POST /api/integrations/upmind/vouchers'],['Signing secret',data.configured?'Configured on server':'Missing'],['Eligibility','Upmind verifies payment above USD 15'],['Voucher email',data.voucherEmailOwner==='app'?'App · Test Inbox only':'Upmind'],['Redemption webhook','Local receiver'],['Live delivery','Disabled']]}/>
  <h3>Recent issuance requests</h3><p>View webhook attempts and retries under Deliveries.</p>
  {data.events.map((r:any)=><p key={r.id}>{date(r.created_at,true)} · HTTP {r.detail.status} · {clean(r.detail.result)} · {r.detail.elapsedMs} ms</p>)}
  {!data.events.length&&<p>No issuance requests recorded yet.</p>}
 </div>
}

export function Reports({api}:{api:Api}){
 const [from,start]=useState(''),[to,end]=useState(''),[rows,set]=useState<any[]>([]),[selected,select]=useState<any>(),[error,fail]=useState(''),[loading,wait]=useState(true);
 const params=new URLSearchParams({...from?{from}:{},...to?{to}:{}});
 const query=params.toString();
 useEffect(()=>{
  let active=true;wait(true);fail('');set([]);
  api('/admin/reports?'+query).then(items=>{if(active)set(items)}).catch(e=>{if(active)fail(e.message)}).finally(()=>{if(active)wait(false)});
  return()=>{active=false};
 },[api,query]);
 return <div className="panel">
  <div className="tableTools"><label>From · Dhaka<input type="date" max={to} value={from} onChange={e=>start(e.target.value)}/></label>
   <label>Through · Dhaka<input type="date" min={from} value={to} onChange={e=>end(e.target.value)}/></label>
   {rows.length>0&&<a href={'/api/history/export?'+query}>Download transactions CSV</a>}</div>
  {error&&<p role="alert">{error}</p>}
  <AdminTable title="Settlement report" loading={loading} rows={rows} select={select} columns={['Partner','Discount','On hold','Paid','Outstanding'].map((label,i)=>({label,right:i>0}))}
   cells={r=>[r.name,money(r.discount),money(r.held),money(r.paid),money(+r.payable + +r.adjustment - +r.paid)]}/>
  {selected&&<Modal title={selected.name} close={()=>select(undefined)}>
   <Facts items={Object.entries({face:'Voucher face value',bill:'Bills',discount:'Discount',due:'Customer paid',forfeited:'Forfeited',held:'Pending verification',payable:'Original payable',adjustment:'Adjustments',paid:'Partner paid'}).map(([k,v])=>[v,money(selected[k])])}/>
   <p>Outstanding includes receipt holds and signed adjustments.</p>
  </Modal>}
 </div>
}
