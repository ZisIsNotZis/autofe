import path from 'node:path';
import {createApp} from '../../workflow/server.mjs';
import {createArticleSearchDomain} from './domain.mjs';
import {createPublicArticleProvider} from './provider.mjs';
import {createRecordedArticleProvider} from './recorded-provider.mjs';
const recorded=process.argv.includes('--recorded'),portIndex=process.argv.indexOf('--port'),port=portIndex<0?4191:Number(process.argv[portIndex+1]),provider=recorded?await createRecordedArticleProvider():createPublicArticleProvider({directory:path.resolve('.cache/article-search-live-observations')}),directory=path.resolve('.cache/article-search-session-'+(recorded?'recorded':'live'));
const app=await createApp({domain:createArticleSearchDomain({provider}),directory,port,presentation:'reader'});console.log(JSON.stringify({origin:app.origin,sourceMode:provider.mode,directory}));let closing=false;const close=async()=>{if(closing)return;closing=true;try{await app.close();await provider.close();}finally{process.exit();}};process.on('SIGINT',close);process.on('SIGTERM',close);
