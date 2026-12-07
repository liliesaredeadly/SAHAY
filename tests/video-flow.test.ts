import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import { buildApp } from '../apps/api/src/app';
import type { FastifyInstance } from 'fastify';
const exec=promisify(execFile);
let fixture:Buffer;
beforeAll(async()=>{
  const dir=await mkdtemp(join(tmpdir(),'sahay-fixture-')),path=join(dir,'synthetic.mp4');
  try{await exec(ffmpeg.path,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=160x120:r=12','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',path],{timeout:15000,windowsHide:true});fixture=await readFile(path);}finally{await rm(dir,{recursive:true,force:true});}
});
describe('actual video upload and private playback',()=>{
  let app:FastifyInstance,dir:string;
  afterEach(async()=>{await app?.close();if(dir)await rm(dir,{recursive:true,force:true});});
  it('persists and normalizes real video while AI is unconfigured; gates Range playback by session',async()=>{
    dir=await mkdtemp(join(tmpdir(),'sahay-video-'));
    app=await buildApp({dataDir:dir,sessionSecret:'private-test-secret-with-more-than-thirty-two-characters',runWorker:true,provider:{name:'fixture',model:'fixture',configured:false,supportsVideo:true,generate:async()=>{throw Error('Unexpected provider call');}}});
    const cookie=String((await app.inject('/api/status')).headers['set-cookie']).split(';')[0];
    const boundary='sahay-test-boundary';
    const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="caption"\r\n\r\nFictional clip; place unknown.\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="synthetic.mp4"\r\nContent-Type: video/mp4\r\n\r\n'),fixture,Buffer.from('\r\n--'+boundary+'--\r\n')]);
    const response=await app.inject({method:'POST',url:'/api/reports/video',headers:{cookie,'content-type':'multipart/form-data; boundary='+boundary},payload:body});
    expect(response.statusCode).toBe(202);
    const id=response.json().report.id;let report=response.json().report;
    for(let i=0;i<100;i++){report=(await app.inject({url:'/api/reports/'+id,headers:{cookie}})).json().report;if(report.media?.status==='ready'&&report.processingStatus==='failed')break;await new Promise(resolve=>setTimeout(resolve,100));}
    expect(report.media.status).toBe('ready');
    expect(report.media.durationSeconds).toBeGreaterThan(0);
    expect(report.extraction).toBeNull();
    expect(report.processingError).toContain('not configured');
    const video=await app.inject({url:report.media.url,headers:{cookie,range:'bytes=0-31'}});
    expect(video.statusCode).toBe(206);
    expect(video.rawPayload).toHaveLength(32);
    expect(video.headers['content-type']).toBe('video/mp4');
    const strangerCookie=String((await app.inject('/api/status')).headers['set-cookie']).split(';')[0];
    expect((await app.inject({url:report.media.url,headers:{cookie:strangerCookie,range:'bytes=0-31'}})).statusCode).toBe(404);
  });
  it('rejects a text file disguised as video before creating a report',async()=>{
    dir=await mkdtemp(join(tmpdir(),'sahay-invalid-'));
    app=await buildApp({dataDir:dir,sessionSecret:'private-test-secret-with-more-than-thirty-two-characters',runWorker:false});
    const cookie=String((await app.inject('/api/status')).headers['set-cookie']).split(';')[0],boundary='sahay-invalid-boundary';
    const body=Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="attack.mp4"\r\nContent-Type: video/mp4\r\n\r\n<script>alert(1)</script>\r\n--'+boundary+'--\r\n');
    const result=await app.inject({method:'POST',url:'/api/reports/video',headers:{cookie,'content-type':'multipart/form-data; boundary='+boundary},payload:body});
    expect(result.statusCode).toBe(400);
    expect((await app.inject({url:'/api/reports',headers:{cookie}})).json().total).toBe(0);
  });
});
