import 'dotenv/config';
import { buildApp } from './app';
const app=await buildApp();
const config=(app as any).sahay.config;
await app.listen({host:config.host,port:config.port});
console.log('Sahay API ready at http://'+config.host+':'+config.port+' · Meta key '+(config.provider.configured?'configured':'not configured'));
for(const signal of ['SIGINT','SIGTERM'] as const)process.once(signal,async()=>{await app.close();process.exit(0);});
