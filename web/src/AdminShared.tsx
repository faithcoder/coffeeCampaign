export type Api=(path:string,body?:unknown)=>Promise<any>;
export const initials=(s:string)=>s.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
export const money=(n:number)=>'৳'+(Number(n)/100).toLocaleString('en-US',{maximumFractionDigits:2});
export const date=(d:string,time=false)=>d?new Date(d).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',...(time?{hour:'2-digit',minute:'2-digit'}:{}),timeZone:'Asia/Dhaka'}):'—';
export const clean=(s:string)=>s.replace(/[._]/g,' ').replace(/^./,c=>c.toUpperCase());
export function Status({value}:{value:string}){return <span className={'state '+value}>{clean(value==='submitted'?'In review':value)}</span>}

