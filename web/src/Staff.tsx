import {useEffect,useState} from 'react';
type Api=(path:string,body?:unknown)=>Promise<any>;
export function Staff({api,owner=false,create=false,done,legacy}:{api:Api;owner?:boolean;create?:boolean;done?:()=>Promise<void>;legacy?:()=>void}){
 const [revision,refresh]=useState(0);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <section className={create?'history':'login'}>
  <h2>{create?'Add Users':owner?'Super admin sign-in':'Administrator sign-in'}</h2>
  {create&&<p>Administrators can manage users and all settings. They sign in at /staff.</p>}
  <form onSubmit={async e=>{
   e.preventDefault();if(busy)return;
   const form=e.currentTarget,fields=Object.fromEntries(new FormData(form));
   setBusy(true);setMessage('');
   try{
    if(create){
     await api('/admin/users',fields);form.reset();refresh(n=>n+1);setMessage('Administrator added for '+fields.email);return;
    }
    await api('/auth/password',{...fields,superLogin:owner});
    await done?.();
   }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
  }}>
    <label>Email<input name="email" type="email" required autoComplete="username" maxLength={254}/></label>
    <label>{create?'Initial password':'Password'}<input name="password" type="password" minLength={12} maxLength={128} required autoComplete={create?'new-password':'current-password'}/></label>
    {create&&<small>Use at least 12 characters.</small>}
   <button disabled={busy}>{busy?'Please wait…':create?'Add administrator':'Sign in'}</button>
   {legacy&&<button type="button" className="quiet" onClick={legacy}>Use a verification code</button>}
  </form>
  <p role="status">{message}</p>
  {create&&<Directory api={api} revision={revision}/>}
 </section>
}
type Member={id:string;email:string;has_password:number;owner:boolean;canManage:boolean;canReset:boolean};
function Directory({api,revision}:{api:Api;revision:number}){
 const [action,setAction]=useState<'email'|'remove'|'password'>('password');
 function start(user:Member,next:typeof action){setMessage('');setAction(next);setTarget(user)}
 const [query,setQuery]=useState(''),[reload,setReload]=useState(0);
 const [users,setUsers]=useState<Member[]>([]),[target,setTarget]=useState<Member>(),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  api('/admin/users').then(items=>{if(active)setUsers(items)}).catch(e=>{if(active)setMessage(e.message)});
  return ()=>{active=false};
 },[api,revision,reload]);
 const filtered=users.filter(u=>u.email.toLowerCase().includes(query.trim().toLowerCase()));
 return <div className="wrap">
  <h3>Administrators ({users.length})</h3>
  <p>Administrators sign in at /staff and have full dashboard access. Partner team members are listed in Partners → Team access.</p>
  <label>Search administrators<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search by email"/></label>
  <button className="quiet" disabled={busy} onClick={()=>{setTarget(undefined);setMessage('');setReload(n=>n+1)}}>Refresh list</button>
  {query&&!filtered.length&&<p>No matching administrator.</p>}
  {filtered.map(u=><div key={u.id} className="history" style={{overflowWrap:'anywhere'}}>
   <strong>{u.email}</strong>
   <p>{u.owner?'Super admin':'Administrator'} · {u.has_password?'Password set':'Verification code login'}</p>
   <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
   {u.canManage&&<button className="quiet" disabled={busy} onClick={()=>start(u,'email')}>Edit email</button>}
   {u.canReset&&<button className="quiet" disabled={busy} onClick={()=>start(u,'password')}>Reset password</button>}
   {u.canManage&&<button className="quiet" style={{color:'#ab2635'}} disabled={busy} onClick={()=>start(u,'remove')}>Remove</button>}
   </div>
   {target?.id===u.id&&action!=='password'&&<form key={action} onSubmit={async e=>{
    e.preventDefault();if(busy)return;
    const email=String(new FormData(e.currentTarget).get('email')??'').trim().toLowerCase();
    setBusy(true);setMessage('');
    try{
     await api('/admin/users/'+u.id+'/manage',{action,previous:target.email,...(action==='remove'?{confirmed:true}:{email})});
     setUsers(list=>action==='remove'?list.filter(item=>item.id!==u.id):list.map(item=>item.id===u.id?{...item,email}:item));
     setTarget(undefined);setMessage(action==='remove'?'Removed '+u.email+'.':'Sign-in email changed to '+email+'.');
    }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
   }}>
    {action==='email'?<><label>New sign-in email<input name="email" type="email" required maxLength={254} defaultValue={u.email}/></label><p>Saving signs this administrator out on all devices.</p></>:<p>Remove <strong>{u.email}</strong>? This ends all sessions and revokes access. Audit history is preserved.</p>}
    <button disabled={busy} style={action==='remove'?{background:'#ab2635'}:undefined}>{action==='remove'?'Confirm removal':'Save email'}</button>
    <button type="button" className="quiet" disabled={busy} onClick={()=>setTarget(undefined)}>Cancel</button>
   </form>}
   {target?.id===u.id&&action==='password'&&<form onSubmit={async e=>{
    e.preventDefault();if(busy)return;
    const fields=new FormData(e.currentTarget),password=fields.get('password');
    if(password!==fields.get('confirm')){setMessage('Passwords do not match.');return}
    setBusy(true);setMessage('');
    try{
     const result=await api('/admin/users/'+u.id+'/password',{password});
     if(result.signedOut){location.assign(u.owner?'/superass':'/staff');return}
     setTarget(undefined);setMessage('Password updated for '+u.email+'. All sessions signed out.');
    }catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
   }}>
    <p>Changing this password signs the user out on all devices.</p>
    <label>New password<input type="password" name="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
    <label>Confirm password<input type="password" name="confirm" required minLength={12} maxLength={128} autoComplete="new-password"/></label>
    <button disabled={busy}>Save new password</button>
    <button type="button" className="quiet" disabled={busy} onClick={()=>setTarget(undefined)}>Cancel</button>
   </form>}
   {target?.id===u.id&&message&&<p role="alert">{message}</p>}
  </div>)}
  {!target&&<p role="status">{message}</p>}
 </div>
}
