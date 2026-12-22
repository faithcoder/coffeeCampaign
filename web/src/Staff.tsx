import {useState} from 'react';
type Api=(path:string,body?:unknown)=>Promise<any>;
export function Staff({api,owner=false,create=false,done,legacy}:{api:Api;owner?:boolean;create?:boolean;done?:()=>Promise<void>;legacy?:()=>void}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <section className={create?'history':'login'}>
  <h2>{create?'Add Users':owner?'Super admin sign-in':'Administrator sign-in'}</h2>
  {create&&<p>New administrators sign in at /staff. Only the super admin can add users.</p>}
  <form onSubmit={async e=>{
   e.preventDefault();if(busy)return;
   const form=e.currentTarget,fields=Object.fromEntries(new FormData(form));
   setBusy(true);setMessage('');
   try{
    if(create){
     await api('/admin/users',fields);form.reset();setMessage('Administrator added for '+fields.email);return;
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
 </section>
}
