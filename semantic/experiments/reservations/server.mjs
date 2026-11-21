import {createApp} from '../../workflow/server.mjs';
import {reservationDomain} from './domain.mjs';
const index=process.argv.indexOf('--port'),port=index<0?4178:Number(process.argv[index+1]);
const app=await createApp({domain:reservationDomain,port});console.log('AutoFE Reservations: '+app.origin);console.log('Local demo data: '+app.store.file);
let closing=false;const close=async()=>{if(closing)return;closing=true;await app.close();process.exit(0);};process.on('SIGINT',close);process.on('SIGTERM',close);
