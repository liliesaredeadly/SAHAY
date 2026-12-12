import {appendFile,readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import dotenv from 'dotenv';
import {generateVAPIDKeys} from 'web-push';

const contact=(process.argv[2]||'').trim();
function contactUri(value){
  if(!value||/[\s"'#\\]/.test(value))throw Error('Enter a public project email address or HTTPS contact page.');
  const address=value.replace(/^mailto:/i,'');
  if(/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(address))return 'mailto:'+address;
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.search||!url.hostname.includes('.'))throw Error('Use a public HTTPS support page without credentials or query parameters.');
  return url.href;
}

try {
  const subject=contactUri(contact);
  const file=existsSync('.env.local')?'.env.local':'.env';
  const env={};
  for(const path of ['.env','.env.local'])if(existsSync(path))Object.assign(env,dotenv.parse(await readFile(path)));
  if(Boolean(env.WEATHER_VAPID_PUBLIC)!==Boolean(env.WEATHER_VAPID_PRIVATE))throw Error('The VAPID key pair is incomplete. Review the local environment before changing keys.');
  if(env.WEATHER_VAPID_PUBLIC && env.WEATHER_VAPID_SUBJECT && env.WEATHER_VAPID_SUBJECT!==subject)throw Error('A different sender contact is already configured. Review the local environment before changing it.');
  const lines=[];
  if(!env.WEATHER_VAPID_PUBLIC){
    const keys=generateVAPIDKeys();
    lines.push('WEATHER_VAPID_PUBLIC='+keys.publicKey,'WEATHER_VAPID_PRIVATE='+keys.privateKey);
  }
  if(!env.WEATHER_VAPID_SUBJECT)lines.push('WEATHER_VAPID_SUBJECT='+subject);
  if(lines.length)await appendFile(file,'\n# Local browser-push sender\n'+lines.join('\n')+'\n',{mode:0o600});
  console.log('Local browser-push sender configured. Restart the web server and worker to load it.');
}catch(error){console.error(error.message);process.exitCode=1;}
