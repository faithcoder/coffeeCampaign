import {useEffect,useState} from 'react';
type Api=(path:string,body?:unknown)=>Promise<any>;
export function Staff({api,owner=false,create=false,done,legacy}:{api:Api;owner?:boolean;create?:boolean;done?:()=>Promise<void>;legacy?:()=>void}){
 const [revision,refresh]=useState(0);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <section className={create?'history':'login'}>
  <h2>{create?'Add Users':owner?'Super admin sign-in':'Administrator sign-in'}</h2>
  {create&&<p>New administrators sign in at /staff. Password administrators have full settings and user management access.</p>}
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
    <label>Password<input name="password" type="password" minLength={12} maxLength={128} required autoComplete={create?'new-password':'current-password'}/></label>
    {create&&<small>Use at least 12 characters.</small>}
   <button disabled={busy}>{busy?'Please wait…':create?'Add administrator':'Sign in'}</button>
   {legacy&&<button type="button" className="quiet" onClick={legacy}>Use a verification code</button>}
  </form>
  <p role="status">{message}</p>
  {create&&<Directory api={api} revision={revision}/>}
 </section>
}
type Member={id:string;email:string;has_password:number;owner:boolean;canReset:boolean};
function Directory({api,revision}:{api:Api;revision:number}){
 const [users,setUsers]=useState<Member[]>([]),[target,setTarget]=useState<Member>(),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{api('/admin/users').then(setUsers).catch(e=>setMessage(e.message))},[api,revision]);
 return <div className="wrap">
  <h3>Administrators ({users.length})</h3>
  {users.map(u=><div key={u.id} className="history" style={{overflowWrap:'anywhere'}}>
   <strong>{u.email}</strong>
   <p>{u.owner?'Super admin':'Administrator'} · {u.has_password?'Password set':'Verification code login'}</p>
   {u.canReset&&<button className="quiet" disabled={busy} onClick={()=>{setMessage('');setTarget(u)}}>Reset password</button>}
   {target?.id===u.id&&<form onSubmit={async e=>{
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
  </div>)}
  <p role="status">{message}</p>
 </div>
}
