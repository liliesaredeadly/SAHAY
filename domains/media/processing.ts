import {spawn} from 'node:child_process';
import {open,readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import ffprobe from 'ffprobe-static';
import sharp from 'sharp';
import {normalizeVideo,probeVideo} from '../../apps/api/src/media';
import {measurePacketTiming, packetTimingArgs} from './packet-timing';
import {AUDIO_DURATION_LIMIT} from './limits';

export interface ProcessedAttachment {path:string;mime:string;bytes:number;durationSeconds:number|null;frames:Array<{dataUrl:string;atSeconds:number|null}>;audioPath:string|null;hasAudio?:boolean;}
export interface AttachmentOptions {alreadyProcessed?:boolean;maxFrames?:number;extractAudio?:boolean;}
export class MediaProcessingError extends Error {
 constructor(message:string,readonly retryable=false){super(message);this.name='MediaProcessingError';}
}
const MAX_BYTES=25*1024*1024;
async function binary(command:string,args:string[],timeout=90_000):Promise<string>{
 return await new Promise((done,reject)=>{
  const child=spawn(command,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='',failure:MediaProcessingError|undefined,settled=false;
  const finish=(error?:MediaProcessingError)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else done(output);};
  const timer=setTimeout(()=>{failure=new MediaProcessingError('Media processing exceeded its time limit.',true);child.kill('SIGKILL');},timeout);
  child.stdout.on('data',(chunk:Buffer)=>{if(failure)return;if(output.length+chunk.length>1_048_576){failure=new MediaProcessingError('Invalid media metadata.');child.kill('SIGKILL');}else output+=chunk.toString();});
  child.stderr.on('data',()=>{});
  child.once('error',()=>finish(new MediaProcessingError('Media processor unavailable.',true)));
  child.once('close',code=>finish(failure??(code===0?undefined:new MediaProcessingError('Invalid or unsupported media.'))));
 });
}
const ffbase=['-hide_banner','-loglevel','error','-nostdin','-y','-threads','2','-filter_threads','1','-protocol_whitelist','file,pipe'];
async function header(path:string){
 const file=await stat(path);
 if(!file.isFile()||!file.size||file.size>MAX_BYTES)throw new MediaProcessingError('Attachment exceeds the size limit.');
 const bytes=Buffer.alloc(16),handle=await open(path,'r');
 try{await handle.read(bytes,0,16,0);}finally{await handle.close();}
 return bytes;
}
function audioMagic(h:Buffer){return h.subarray(0,4).toString()==='RIFF'&&h.subarray(8,12).toString()==='WAVE'||h.subarray(0,4).toString()==='OggS'||h.subarray(0,3).toString()==='ID3'||h[0]===0xff&&(h[1]&0xe0)===0xe0||h.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))||h.subarray(4,8).toString()==='ftyp';}
async function audioProbe(path:string){
 let result:{streams?:Array<{codec_type?:string;codec_name?:string;channels?:number;sample_rate?:string}>;format?:{duration?:string;format_name?:string}};
 const args=['-v','error','-protocol_whitelist','file,pipe'];
 let duration:number;
 try{
  result=JSON.parse(await binary(ffprobe.path,[...args,'-show_streams','-show_format','-of','json',path],15_000));
  duration=Number(result.format?.duration);
  if((!Number.isFinite(duration)||duration<=0)&&result.format?.format_name?.split(',').includes('webm')){
   const timing=await binary(ffprobe.path,[...args,...packetTimingArgs,path],15_000);
   duration=measurePacketTiming(timing).duration;
  }
 }
 catch(error){if(error instanceof MediaProcessingError&&error.retryable)throw error;throw new MediaProcessingError('The audio could not be decoded.');}
 const streams=result.streams??[];
  if(!Array.isArray(streams)||!streams.some(stream=>stream.codec_type==='audio')||streams.some(stream=>stream.codec_type==='video')||!Number.isFinite(duration)||duration<=0||duration>AUDIO_DURATION_LIMIT)throw new MediaProcessingError('Voice recordings must contain audio only and be at most 60 seconds, allowing 0.25 seconds for container timing.');
 return {duration,streams};
}
async function audioToWav(input:string,output:string){
  await binary(ffmpeg.path,[...ffbase,'-i',input,'-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-ac','1','-ar','16000','-c:a','pcm_s16le','-t',String(AUDIO_DURATION_LIMIT),'-fs',String(4*1024*1024),output]);
 const validated=await audioProbe(output),bytes=(await stat(output)).size;
 if(bytes<=44||bytes>4*1024*1024||validated.streams.some(stream=>stream.codec_type==='audio'&&(stream.codec_name!=='pcm_s16le'||stream.channels!==1||stream.sample_rate!=='16000')))throw new MediaProcessingError('The audio could not be normalized.');
 return validated.duration;
}
async function videoFrames(path:string,id:string,directory:string,budget:number):Promise<ProcessedAttachment['frames']>{
 if(!budget)return [];
 const timing=JSON.parse(await binary(ffprobe.path,['-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0','-show_entries','stream=nb_frames,duration,avg_frame_rate','-of','json',path],15_000)) as {streams?:Array<{nb_frames?:string;duration?:string}>};
 const stream=timing.streams?.[0];
 const total=Number(stream?.nb_frames)||Math.floor(Number(stream?.duration)*24+.000001);
 if(!Number.isSafeInteger(total)||total<1||total>727)throw new MediaProcessingError('Video frame timing could not be validated.');
 const count=Math.min(budget,total),indices=Array.from({length:count},(_,index)=>Math.min(total-1,Math.floor(total*(index+.5)/count)));
 const pattern=join(directory,id+'-frame-%02d.jpg');
 await binary(ffmpeg.path,[...ffbase,'-i',path,'-map','0:v:0','-vf',`select=${indices.map(index=>`eq(n\\,${index})`).join('+')},scale='min(640,iw)':-2`,'-vsync','0','-frames:v',String(count),'-map_metadata','-1','-q:v','4',pattern],20_000);
 const frames:ProcessedAttachment['frames']=[];
 for(let index=0;index<count;index++){
  const frame=join(directory,id+'-frame-'+String(index+1).padStart(2,'0')+'.jpg');
  const size=(await stat(frame)).size;if(size<=0||size>1024*1024)throw new MediaProcessingError('Video frame exceeds the processing limit.');
  const bytes=await readFile(frame);frames.push({dataUrl:'data:image/jpeg;base64,'+bytes.toString('base64'),atSeconds:indices[index]/24});
 }
 return frames;
}
export async function processAttachment(input:string,kind:'image'|'video'|'audio',directory:string,options:AttachmentOptions={}):Promise<ProcessedAttachment>{
 if(!['image','video','audio'].includes(kind))throw new MediaProcessingError('Unsupported attachment kind.');
 const head=await header(input),id=randomUUID();
 const maxFrames=options.maxFrames===undefined?4:Math.max(0,Math.min(4,Number.isFinite(options.maxFrames)?Math.floor(options.maxFrames):0));
 const extractAudio=options.extractAudio!==false;
 if(kind==='image'){
  if(!(head[0]===0xff&&head[1]===0xd8||head.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||head.subarray(0,4).toString()==='RIFF'&&head.subarray(8,12).toString()==='WEBP'))throw new MediaProcessingError('Upload a valid JPEG, PNG or WebP image.');
  if((await stat(input)).size>8*1024*1024)throw new MediaProcessingError('Images must be at most 8 MiB.');
  const image=sharp(input,{limitInputPixels:16_000_000,animated:false,failOn:'warning'}).timeout({seconds:15});
  const metadata=await image.metadata();if(!metadata.width||!metadata.height||(metadata.pages??1)>1)throw new MediaProcessingError('Unsupported image dimensions or animation.');
  const path=join(directory,id+'.jpg');await image.rotate().resize({width:1280,height:1280,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toFile(path);
  const data=await readFile(path);if(data.length>8*1024*1024)throw new MediaProcessingError('Images must be at most 8 MiB.');
  return {path,mime:'image/jpeg',bytes:data.length,durationSeconds:null,frames:maxFrames?[{dataUrl:'data:image/jpeg;base64,'+data.toString('base64'),atSeconds:null}]:[],audioPath:null,hasAudio:false};
 }
 if(kind==='video'){
  let path=input,result:{bytes:number;durationSeconds:number};
  try{
   if(options.alreadyProcessed){const validated=await probeVideo(input);if(validated.format!=='mp4'||validated.videoCodec!=='h264'||Math.abs(validated.fps-24)>.001||validated.width>1280||validated.height>720)throw new MediaProcessingError('Invalid processed video.');result=validated;}
   else{path=join(directory,id+'.mp4');result=await normalizeVideo(input,path);}
  }catch(error){if(typeof error==='object'&&error!==null&&['MEDIA_TIMEOUT','MEDIA_PROCESSING_FAILED'].includes(String((error as {code?:string}).code)))throw new MediaProcessingError('Media processor unavailable.',true);throw error;}
  const probe=await probeVideo(path),frames=await videoFrames(path,id,directory,maxFrames);
  let audioPath:string|null=null;
  if(extractAudio&&probe.audioCodecs.length){audioPath=join(directory,id+'.wav');await audioToWav(path,audioPath);}
  return {path,mime:'video/mp4',bytes:result.bytes,durationSeconds:result.durationSeconds,frames,audioPath,hasAudio:probe.audioCodecs.length>0};
 }
 if(!audioMagic(head))throw new MediaProcessingError('Upload a supported audio recording.');
 const source=await audioProbe(input);
 if(options.alreadyProcessed&&source.streams.some(stream=>stream.codec_type==='audio'&&(stream.codec_name!=='pcm_s16le'||stream.channels!==1||stream.sample_rate!=='16000')))throw new MediaProcessingError('Invalid processed audio.');
 const path=options.alreadyProcessed?input:join(directory,id+'.wav');
 const duration=options.alreadyProcessed?source.duration:await audioToWav(input,path);
 return {path,mime:'audio/wav',bytes:(await stat(path)).size,durationSeconds:duration,frames:[],audioPath:extractAudio?path:null,hasAudio:true};
}
