import {PhotoPicker} from './Brand';
import {PartnerProfile} from './PartnerProfile';
import {useEffect,useState} from 'react';
import {AdminTable,Modal,Facts,Pager} from './AdminTable';
import {ArrowLeft,Plus,Search} from 'lucide-react';
import {type Api,clean,date,money,Status} from './AdminShared';
import {CampaignEditor} from './CampaignEditor';
import {PartnerSetup} from './PartnerSetup';
import {PartnerInvitations} from './PartnerInvitations';
import {PartnerBranches} from './PartnerBranches';

type Row=Record<string,any>&{id:string};
const columns:Record<string,string[]>={
 Vouchers:['Customer','Campaign','Value','Status'],
 Campaigns:['Campaign','Value','Validity','Status'],
 Customers:['Customer','Email','Invoice phone','Vouchers','Joined'],
 Partners:['Partner','Branches','Active branches','Added'],
 Requests:['Invoice','Customer','Requested','Status'],
 Receipts:['Partner / Branch','Bill','Discount','Status'],
 Payouts:['Partner','Allocated','Created','Status'],
 Audit:['Activity','Performed by','Date & time','Record']
};
function cells(page:string,r:Row){
 switch(page){
  case 'Vouchers':return [<>{r.name}<small>{r.email}</small></>,<>{r.campaign}<small>{r.invoice_number}</small></>,(r.percent_bps?r.percent_bps/100+'% ≤ ':'')+money(r.face_poisha),<Status value={r.state}/>];
  case 'Campaigns':return [<>{r.name}<small>{r.offer}</small></>,(r.percent_bps?r.percent_bps/100+'% ≤ ':'')+money(r.face_poisha),r.validity_days+' days',<Status value={r.state}/>];
  case 'Customers':return [r.name,r.email,r.phone||'—',r.vouchers,date(r.created_at)];
  case 'Partners':return [r.name,r.branches,r.active,date(r.created_at)];
  case 'Requests':return [<>{r.invoice_number}{r.upmind_customer_id&&<small>Upmind ID · {r.upmind_customer_id}</small>}</>,<>{r.customer_name||r.email_key}{r.reason==='customer_sync'&&<small>Verify eligibility in Upmind</small>}</>,date(r.created_at),<Status value={r.state}/>];
  case 'Receipts':return [<>{r.partner}<small>{r.branch} · {r.reference.slice(-8)}</small></>,money(+r.bill_bdt*100),money(+r.discount_bdt*100),<Status value={r.status}/>];
  case 'Payouts':return [<>{r.partner}<small>Batch {r.id.slice(0,8)}</small></>,money(+r.allocated_bdt*100),date(r.created_at),<Status value={r.state}/>];
  default:return [clean(r.action),r.actor||'System',date(r.created_at,true),r.entity_id.slice(0,8)];
 }
}
export function Records({page,api,create,changed}:{page:string,api:Api,create:boolean,changed:()=>void}){
 const [data,setData]=useState<Row[]>([]),[eligible,setEligible]=useState<Row[]>([]),[selected,setSelected]=useState<string[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState('');
 const readTab=()=>location.hash.match(/^#partners\/([0-9a-f-]{36})$/i)?.[1]??(location.hash==='#outlets'||location.hash==='#partners/branches'?'Branches':location.hash==='#partners/team'?'Team access':'Directory');
 const [tab,setTab]=useState(readTab),[setup,setSetup]=useState(false),[partnerNotice,setPartnerNotice]=useState('');
 useEffect(()=>{
  const change=()=>{setTab(readTab());setReserve(false);setNote('');setSetup(false);setPartnerNotice('')};
  window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change);
 },[]);
 const [newPartner,setNewPartner]=useState('');
 const [editing,setEditing]=useState<string|null|undefined>(create?null:undefined);
 const [open,setOpen]=useState(''),[reason,setReason]=useState(''),[q,setQ]=useState(''),[status,setStatus]=useState(''),[num,setNum]=useState(1);
 const [batch,setBatch]=useState(false),[verified,verify]=useState(false);
 const pending=data.filter(row=>row.state==='pending_review');
 const picked=pending.filter(row=>selected.includes(row.id));
 const [revision,setRevision]=useState(0);
 const [issued,setIssued]=useState<{code:string;email:string;phone:string;invoice:string;expires:string;emailDelivery:string;delivery:string}>();
 const [copied,setCopied]=useState('');
 const [custom,setCustom]=useState(false);
 const [repeat,setRepeat]=useState<Row>(),[check,setCheck]=useState('');
 async function addCustomer(existing?:Row){
  setError('');setNote('');setCheck('');
  try{setOptions(await api('/admin/issue-options'));toggle('');setCustom(false);setRepeat(existing);setAdding(true)}
  catch(e){setError((e as Error).message)}
 }
 const [adding,setAdding]=useState(false);
 const [grant,setGrant]=useState(false),[options,setOptions]=useState<Row[]>([]);
 const [partnerId,setPartnerId]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const [reserve,setReserve]=useState(false);
 const [count,setCount]=useState(0);
 function load(){setRevision(n=>n+1)}
 useEffect(()=>{
  let active=true;
  if(page==='Requests'){setSelected([]);setBatch(false);verify(false)}
  setLoading(true);
  const timer=setTimeout(()=>{
   api('/admin/list/'+page.toLowerCase()+'?'+new URLSearchParams({q,status,page:String(num)}))
    .then(result=>{if(active){setData(result.items);setCount(result.total);setNum(result.current)}})
    .catch(e=>{if(active)setError(e.message)})
    .finally(()=>{if(active)setLoading(false)});
  },q?180:0);
  return()=>{active=false;clearTimeout(timer)};
 },[page,api,q,status,num,revision]);
 useEffect(()=>{
  if(page==='Payouts'||page==='Partners')api('/admin/payout-eligible').then(setEligible).catch(e=>setError(e.message));
 },[page,api,revision]);
 function toggle(id:string){verify(false);setReason('');setOpen(id);setError('');setNote('')}
 async function act(path:string,body:unknown){
  if(busy)return;
  setBusy(true);setError('');
  try{
   const result=await api('/admin/'+path,body);
   setBatch(false);verify(false);setReason('');setSelected([]);setNote(result.message??'Changes saved.');
   if(path==='vouchers'){setGrant(false);setNum(1);setQ('');setStatus('')}
   if(path==='payouts'&&page==='Partners'){setReserve(false);setPartnerId('');setNote('Batch reserved. Open Payouts to approve it.')}
   else if(path==='payouts'){setReserve(false);setOpen(result.id);setNum(1);setQ('');setStatus('')}
   else if(page!=='Payouts')setOpen('');
   await load();changed();
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 const states: string[]=({
  Vouchers:['available','expired','revoked','redeemed'],Campaigns:['draft','scheduled','active','paused','ended'],Requests:['pending_review','issued','rejected'],
  Payouts:['reserved','approved','paid','cancelled'],Receipts:['submitted','approved','disputed','resubmission_required','rejected']
 } as Record<string,string[]>)[page]??[];
 const profileId=page==='Partners'&&tab.length===36?tab:'';
 const active=data.find(r=>r.id===open);
 const chosen=eligible.filter(r=>selected.includes(r.id));
 const total=(key:string)=>(chosen.reduce((s,r)=>s+Number(r[key]),0)/100).toFixed(2);
 const valid=!busy&&reason.trim().length>=3;
 const confirmEligibility=<label className="check"><input type="checkbox" checked={verified} onChange={e=>verify(e.target.checked)}/>I checked eligibility in Upmind for each invoice and authorize voucher issuance.</label>;
 const why=<label>Decision reason<input value={reason} maxLength={255} onChange={e=>setReason(e.target.value)} placeholder="Explain this action"/></label>;
 function details(r:Row){
  switch(page){
   case 'Customers':return <><button onClick={()=>addCustomer(r)}>Issue another voucher</button><form onSubmit={e=>{e.preventDefault();void act('customers/'+r.id+'/name',{name:new FormData(e.currentTarget).get('name'),previous:r.name,reason})}}>
    <label>Display name<input name="name" required maxLength={120} defaultValue={r.name}/></label>{why}
    <button disabled={!valid}>Save customer name</button>
   </form></>;

   case 'Vouchers':return <>
    <Facts items={[[r.invoice_number.startsWith('TEST:')?'Test grant':'Invoice',r.invoice_number],['Upmind customer ID',r.upmind_customer_id??'—'],['Code',r.code],['Offer',r.offer],['Issued',date(r.created_at,true)],['Expiry',date(r.expires_at,true)],['Terms',r.terms]]}/>
    {r.state==='available'&&<>{why}<h4>Send the existing voucher</h4>
     <p>Email goes to the invoice address. SMS uses a verified phone or the signed invoice phone. Live delivery may incur charges.</p>
     {['email','sms'].map(channel=><button key={channel} disabled={!valid} onClick={()=>{if(window.confirm('Send the existing voucher by '+channel.toUpperCase()+'?'))void act('vouchers/'+r.id+'/resend',{channel,reason,requestId:crypto.randomUUID()})}}>Resend {channel==='sms'?'SMS':'email'}</button>)}
     <h4>Disable voucher</h4><p>Both actions permanently disable this voucher.</p>
     {['expire','revoke'].map(action=><button className="quiet" key={action} disabled={!valid} onClick={()=>act('vouchers/'+r.id+'/action',{action,reason})}>{clean(action)} voucher</button>)}</>}
   </>;
   case 'Campaigns':return <><p>{date(r.starts_at)} – {date(r.ends_at)}</p>
    <button onClick={()=>{setOpen('');setEditing(r.id);window.scrollTo(0,0)}}>Edit campaign</button>
    {['active','paused','ended'].filter(s=>s!==r.state).map(s=><button className="quiet" key={s} disabled={busy} onClick={()=>act('campaigns/'+r.id+'/state',{state:s})}>{s==='active'?'Activate':s==='paused'?'Pause':'End campaign'}</button>)}</>;
   case 'Requests':return <><Facts items={[['Upmind customer ID',r.upmind_customer_id??'—'],['Payment',r.paid_usd_cents!=null?'USD '+(r.paid_usd_cents/100).toFixed(2):'—']]}/><p>{r.email_key}</p>{r.state==='pending_review'?<>
    {r.reason==='customer_sync'&&<><p>The sender is verified. Payment has not been verified. Approval issues a voucher and queues an email.</p>{confirmEligibility}</>}
    {why}<button disabled={!valid||(r.reason==='customer_sync'&&!verified)} onClick={()=>act('requests/'+r.id+'/decision',{decision:'approve',reason,confirmed:verified})}>Approve</button>
    <button className="quiet" disabled={!valid} onClick={()=>act('requests/'+r.id+'/decision',{decision:'reject',reason})}>Reject</button>
   </>:r.reason&&<p>{r.reason}</p>}</>;
   case 'Receipts':return <><p>{r.reference} · {date(r.created_at,true)} · Voucher {money(r.face_bdt*100)} · Customer paid {money(r.customer_paid_bdt*100)}</p>
    <a target="_blank" rel="noreferrer" href={'/api/admin/receipts/'+r.id+'/image'}>View private receipt</a>
    {r.status==='submitted'?<>{why}{['approved','disputed','resubmission_required','rejected'].map(status=><button className={status==='disputed'?'quiet':''} key={status} disabled={!valid} onClick={()=>act('receipts/'+r.id+'/review',{status,reason})}>{status==='approved'?'Approve receipt':status==='disputed'?'Dispute receipt':status==='rejected'?'Reject receipt':'Request resubmission'}</button>)}</>:<p>{r.review_reason}</p>}</>;
   case 'Payouts':return <><p>Batch {r.id} · {r.allocated_rows} allocated</p>
    {r.state==='paid'&&<p>{r.method} · {r.external_reference} · {r.transfer_date||date(r.paid_at)} {r.transfer_date&&<a target="_blank" rel="noreferrer" href={'/api/admin/payouts/'+r.id+'/proof'}>View private transfer proof</a>}</p>}
    {['reserved','approved'].includes(r.state)&&<>{why}
     {r.state==='reserved'&&<button disabled={!valid} onClick={()=>act('payouts/'+r.id+'/action',{action:'approve',reason})}>Approve batch</button>}
     <button className="quiet" disabled={!valid} onClick={()=>act('payouts/'+r.id+'/action',{action:'cancel',reason})}>Cancel reservation</button>
     {r.state==='approved'&&<form onSubmit={e=>{e.preventDefault();const fields=new FormData(e.currentTarget);fields.set('reason',reason);void act('payouts/'+r.id+'/payment',fields)}}>
      <div className="coordinateFields"><label>Test transfer method<input required name="method" maxLength={120}/></label>
      <label>Test transfer reference<input required name="reference" maxLength={255}/></label></div>
      <label>Transfer date (Bangladesh)<input type="date" name="transferDate" required/></label>
      <PhotoPicker label="Private transfer proof" name="proof"/>
      <label className="check"><input type="checkbox" name="confirmed" value="yes" required/>I checked the Test transfer against this batch total.</label>
      <button disabled={!valid}>Record simulated payment</button>
     </form>}</>}</>;
   case 'Audit':return <><p>Record · {r.entity_id}</p>{Object.entries(r.detail??{}).map(([key,v])=><p key={key}><strong>{clean(key)} </strong>{typeof v==='object'?JSON.stringify(v):String(v)}</p>)}</>;
   default:return <p>{page==='Partners'?'Partner':'Customer'} ID · {r.id}</p>;
  }
 }
 if(page==='Campaigns'&&editing!==undefined)return <div className="panel padded">
  <button className="quiet" onClick={()=>setEditing(undefined)}><ArrowLeft/>Back to campaigns</button>
  <CampaignEditor api={api} campaignId={editing} onSaved={id=>{setEditing(id);void load();changed()}}/>
 </div>;
 return <>
 {page==='Partners'&&<><nav className="partnerTabs" aria-label="Partner administration">{[['Directory','#partners'],['Branches','#partners/branches'],['Team access','#partners/team']].map(([label,href])=><a key={href} href={href} aria-current={(profileId?'Directory':tab)===label?'page':undefined}>{label}</a>)}</nav>
 {partnerNotice&&<p role="status">{partnerNotice}</p>}
 {setup&&<PartnerSetup api={api} branch={tab==='Branches'} defaultPartner={newPartner} close={()=>setSetup(false)} onCreated={(message,id)=>{if(id)setNewPartner(id);setSetup(false);setPartnerNotice(message);load();changed()}}/>}</>}
 {tab==='Branches'&&page==='Partners'?<PartnerBranches api={api} revision={revision} add={()=>setSetup(true)}/>:tab==='Team access'&&page==='Partners'?<div className="panel padded"><PartnerInvitations api={api}/></div>:<>
 {page==='Customers'&&issued&&<Modal title="Voucher issued" close={()=>setIssued(undefined)}>
  <div className="summary wrap">
   <p>Voucher code</p>
   <strong style={{fontSize:'1.75rem',letterSpacing:2,userSelect:'all'}}>{issued.code}</strong>
   <button type="button" className="quiet" onClick={async()=>{try{await navigator.clipboard.writeText(issued.code);setCopied('Code copied.')}catch{setCopied('Select the code above to copy it manually.')}}}>Copy code</button>
   <span role="status">{copied}</span>
  </div>
  <Facts items={[[ 'Invoice',issued.invoice],['Expires',date(issued.expires,true)],['Email',issued.email+' · '+issued.emailDelivery],['SMS',issued.phone+' · '+issued.delivery]]}/>
  <p>Check Deliveries for the latest status of each message.</p>
  <button onClick={()=>setIssued(undefined)}>Done</button>
 </Modal>}
 {page==='Customers'&&adding&&<Modal title={repeat?"Issue another voucher":"Add customer"} busy={busy} close={()=>{setAdding(false);setError('')}}>
  <p>An existing customer with the same email will receive the voucher in their account.</p>
  <form onSubmit={async e=>{
   e.preventDefault();if(busy)return;
   const form=new FormData(e.currentTarget);
   setBusy(true);setError('');
   try{
    const result=await api('/admin/customers',{...Object.fromEntries(form),customInvoice:custom,confirmed:form.has('confirmed'),sendSms:true});
    setCopied('');setIssued({...result,email:String(form.get('email')),phone:String(form.get('phone')),invoice:result.invoiceNumber});
    setAdding(false);setQ('');setNum(1);load();changed();
   }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }}>
   <label>Customer name (optional)<input defaultValue={repeat?.name} name="name" maxLength={120}/></label>
   <label>Email<input type="email" defaultValue={repeat?.email} readOnly={!!repeat} onChange={()=>setCheck('')} name="email" maxLength={254} required/></label>
   <label>Mobile number<input name="phone" type="tel" defaultValue={repeat?.phone} required placeholder="01712345678" maxLength={30}/></label>
   <small>Eligible customers verify their mobile number with a code on first sign-in.</small>
   <label>{custom?'Custom invoice number':'Invoice number'}<input key={String(custom)} name="invoiceNumber" onChange={()=>setCheck('')} minLength={3} maxLength={custom?57:64} required placeholder={custom?'EX-2026-001':'A-INV-123456'}/></label>
   <div style={{display:'flex',alignItems:'center',gap:14,flexWrap:'wrap'}}>
   <button type="button" className="quiet" disabled={busy||custom} onClick={async e=>{
    const fields=new FormData(e.currentTarget.form!);
    setBusy(true);setCheck('');setError('');
    try{setCheck((await api('/admin/customers/check-invoice',{email:fields.get('email'),invoiceNumber:fields.get('invoiceNumber')})).message)}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
   }}>Check Invoice</button>
   <label className="check"><input type="checkbox" checked={custom} disabled={busy} onChange={e=>{setCustom(e.target.checked);setCheck('');setError('')}}/><span>Custom Invoice</span></label>
   </div>
   {custom?<div className="summary wrap">
    <p>Upmind validation is off. The customer will see the SPECIAL: prefix.</p>
    <label>Reason for exception (internal only)<input name="exceptionReason" required minLength={3} maxLength={255} placeholder="Customer goodwill adjustment"/></label>
   </div>:check&&<p role="status">{check}</p>}
   <label>Campaign<select required name="campaignId"><option value="">Choose an active campaign</option>{options.map(o=><option key={o.id} value={o.id}>{o.name} · {money(o.face_poisha)} · {o.validity_days} days</option>)}</select></label>
   {!options.length&&<p role="alert">Activate a campaign with a participating branch first.</p>}
   <label className="check"><input key={String(custom)} type="checkbox" required name="confirmed"/><span>{custom?'I approve issuing this voucher without Upmind payment verification and have checked the recipient details.':'I verified the paid invoice, campaign eligibility and recipient details.'}</span></label>
   <p>Issuing queues both email and SMS with the voucher code, invoice number, expiry and login link.</p>
   {error&&<p role="alert" className="error">{error}</p>}
   <button disabled={busy||!options.length}>{busy?'Issuing…':custom?'Issue exceptional voucher and notify customer':'Issue voucher and notify customer'}</button>
  </form>
 </Modal>}
 {grant&&<Modal title="Issue Test voucher" busy={busy} close={()=>setGrant(false)}>
  <p>Use an existing customer and a unique grant reference. This creates no Upmind invoice, email or callback.</p>
  {error&&<p role="alert">{error}</p>}
  <form onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);void act('vouchers',{email:d.get('email'),campaignId:d.get('campaign'),reference:d.get('reference'),reason})}}>
   <label>Customer email<input required name="email" type="email" maxLength={254}/></label>
   <label>Eligible campaign<select required name="campaign"><option value="">Choose a campaign</option>{options.map(o=><option key={o.id} value={o.id}>{o.name} · {money(o.face_poisha)} · {o.validity_days} days</option>)}</select></label>
   <label>Grant reference<input name="reference" required pattern="[A-Za-z0-9_\-]{3,48}" placeholder="e.g. SUPPORT-123"/></label>
   {why}<button disabled={!valid}>Confirm issuance</button>
  </form>
 </Modal>}
 {reserve&&<Modal title="New payout" close={()=>setReserve(false)} busy={busy}>
  {error&&<p role="alert" className="error">{error}</p>}
  <h2>Approved, unpaid redemptions</h2>
  <p>Select up to 200 visits for one partner. Test reservations send no funds.</p>
  <div className="coordinateFields"><label>From date<input type="date" value={from} max={to} onChange={e=>{setFrom(e.target.value);setSelected([])}}/></label><label>Through date<input type="date" value={to} min={from} onChange={e=>{setTo(e.target.value);setSelected([])}}/></label></div>
  <div className="eligible">{eligible.filter(r=>(!partnerId||partnerId===r.partner_id)&&(!from||r.visit_date>=from)&&(!to||r.visit_date<=to)).map(r=><label className="check" key={r.id}><input type="checkbox" disabled={busy||(chosen.length>0&&chosen[0].partner_id!==r.partner_id)} checked={selected.includes(r.id)} onChange={e=>setSelected(e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id))}/><span className="wrap">{r.partner} · {r.visit_date} · {r.reference} · {money(r.payable_poisha)}</span></label>)}</div>
  <p role="status">{chosen.length} selected · Bills BDT {total('bill_poisha')} · Customer paid BDT {total('due_poisha')} · Partner payable BDT {total('payable_poisha')}</p>
  <button disabled={busy||!chosen.length||chosen.length>200} onClick={()=>act('payouts',{partnerId:chosen[0].partner_id,redemptionIds:selected})}>Reserve selected rows</button>
 </Modal>}
 {!active&&note&&<p className="successNote" role="status">{note}</p>}
 {!active&&!batch&&!reserve&&!grant&&!adding&&error&&<p className="error" role="alert">{error}</p>}
 {profileId?<PartnerProfile key={profileId} id={profileId} api={api}
  payout={()=>{setPartnerId(profileId);setSelected([]);setReserve(true)}}
  changed={()=>{load();changed()}} removed={()=>{location.hash='partners';load();changed()}}/>:<div className="panel">
  <div className="tableTools">
   <div className="search"><Search/><input aria-label={'Search '+page.toLowerCase()} placeholder={'Search '+page.toLowerCase()+'…'} type="search" maxLength={150} value={q} onChange={e=>{setQ(e.target.value);setNum(1);toggle('')}}/></div>
   {states.length>0&&<select aria-label="Filter by status" value={status} onChange={e=>{setStatus(e.target.value);setNum(1);toggle('')}}><option value="">All statuses</option>{states.map(s=><option key={s} value={s}>{clean(s)}</option>)}</select>}
   {page==='Customers'&&<button onClick={()=>addCustomer()}><Plus/>Add customer</button>}
   {page==='Vouchers'&&<button onClick={async()=>{toggle('');try{setOptions(await api('/admin/issue-options'));setGrant(true)}catch(e){setError((e as Error).message)}}}><Plus/>Issue voucher</button>}
   {page==='Payouts'&&<button onClick={()=>{toggle('');setReserve(true)}}><Plus/>New payout</button>}
   {page==='Partners'&&<button onClick={()=>setSetup(true)}><Plus/>Add partner</button>}
   {page==='Campaigns'&&<button onClick={()=>setEditing(null)}><Plus/>Create campaign</button>}
  </div>
  {page==='Requests'&&!loading&&pending.length>0&&<div className="tableTools reviewTools">
   <label className="check"><input type="checkbox" checked={picked.length===pending.length} onChange={e=>setSelected(e.target.checked?pending.map(r=>r.id):[])}/>Select pending on this page ({pending.length})</label>
   <button className="quiet" disabled={busy} onClick={()=>{load();changed()}}>Refresh</button>
   <button disabled={busy||!picked.length} onClick={()=>{toggle('');setBatch(true)}}>Approve selected ({picked.length})</button>
  </div>}
  {batch&&<Modal title="Review selected requests" busy={busy} close={()=>setBatch(false)}>
   <p>Approve {picked.length} requests using the active automatic campaign. Each approval issues one voucher and may send a real email. If any request fails, none will be approved.</p>
   <div className="reviewList">{picked.map(r=><div key={r.id}><strong>{r.invoice_number}</strong><span>{r.email_key}</span><small>{r.paid_usd_cents!=null?'USD '+(r.paid_usd_cents/100).toFixed(2):'Check payment in Upmind'}</small></div>)}</div>
   {why}{confirmEligibility}
   {error&&<p className="error" role="alert">{error}</p>}
   <button disabled={!valid||!verified||!picked.length} onClick={()=>act('requests/approve',{ids:picked.map(r=>r.id),reason,confirmed:true})}>Confirm approval ({picked.length})</button>
  </Modal>}
  <AdminTable title={page} rows={loading?[]:data} columns={columns[page].map(label=>({label,right:['Bill','Discount','Allocated','Value','Vouchers','Branches','Active branches'].includes(label)}))}
    loading={loading} cells={r=>{
     const values=cells(page,r);
     if(page==='Requests'&&r.state==='pending_review')values[0]=<div className="reviewInvoice">
      <label className="check" onClick={e=>e.stopPropagation()}><input type="checkbox" aria-label={'Select invoice '+r.invoice_number} checked={selected.includes(r.id)} onChange={e=>setSelected(e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id))}/></label>
      <span>{values[0]}</span>
     </div>;
     return values;
    }} action={page==="Partners"?"Open partner":"View details"} select={r=>{if(page==="Partners")location.hash="partners/"+r.id;else toggle(r.id)}}/>
  <Pager page={num} size={10} total={count} onPage={setNum}/>
  {active&&<Modal title={({'Vouchers':'Voucher','Campaigns':'Campaign','Requests':'Request','Customers':'Customer','Partners':'Partner','Receipts':'Receipt','Payouts':'Payout','Audit':'Audit event'} as Record<string,string>)[page]+' details'}
   close={()=>toggle('')} busy={busy}>
   {note&&<p className="successNote" role="status">{note}</p>}
   {error&&<p className="error" role="alert">{error}</p>}
   <Facts items={cells(page,active).map((v,i)=>[columns[page][i],v])}/>
   <div className="detailActions">{details(active)}</div>
  </Modal>}
 </div>}</>}
 </>
}
