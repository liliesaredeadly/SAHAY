export function validateMedia(file:Pick<File,'type'|'size'>,duration?:number):string|null{
 const mime=file.type.split(';')[0].toLowerCase();
 const images=['image/jpeg','image/png','image/webp'],videos=['video/mp4','video/webm','video/ogg'],audio=['audio/mpeg','audio/mp4','audio/wav','audio/x-wav','audio/webm','audio/ogg'];
 if(!file.size)return 'This file is empty. Choose a recorded source.';
 if(![...images,...videos,...audio].includes(mime))return 'Choose JPEG, PNG, WebP, MP4, WebM, Ogg, MPEG or WAV media. SVG and GIF are not accepted.';
 if(file.size>(images.includes(mime)?8:25)*1024*1024)return images.includes(mime)?'Images must be no larger than 8 MiB.':'Video and voice files must be no larger than 25 MiB.';
 if(duration!==undefined&&Number.isFinite(duration)&&duration>(videos.includes(mime)?VIDEO_DURATION_LIMIT:audio.includes(mime)?AUDIO_DURATION_LIMIT:Infinity))return videos.includes(mime)?'Video must be no longer than 30 seconds, allowing 0.25 seconds for container timing.':'Voice must be no longer than 60 seconds, allowing 0.25 seconds for container timing.';
 return null;
}
import {AUDIO_DURATION_LIMIT,VIDEO_DURATION_LIMIT} from '../domains/media/limits';
