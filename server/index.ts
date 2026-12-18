import {openDatabase} from './db.js';
import {createApp} from './app.js';
import {readConfig} from './config.js';
const config=readConfig();
if(!process.env.TRUSTED_PROXY_CIDRS) console.warn('Proxy trust is not configured; forwarded client headers are ignored.');
const database=openDatabase();
const server=createApp(database).listen(config.port,config.host,()=>console.log(`Test application listening at http://${config.host}:${config.port}`));
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>server.close(()=>{void database.end()}));
