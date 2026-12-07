import{expect,it}from'vitest';
import{validateMedia}from'./media-validation';
it('rejects unsupported and oversized images before any upload',()=>{expect(validateMedia({type:'image/svg+xml',size:100})).toMatch(/JPEG/);expect(validateMedia({type:'image/png',size:8*1024*1024+1})).toMatch(/8 MiB/);expect(validateMedia({type:'image/webp',size:1000})).toBeNull();});
it('bounds video and voice duration separately',()=>{expect(validateMedia({type:'video/webm',size:1000},31)).toMatch(/30 seconds/);expect(validateMedia({type:'audio/webm',size:1000},61)).toMatch(/60 seconds/);expect(validateMedia({type:'audio/ogg',size:1000},45)).toBeNull();});
it('rejects empty and over-25 MiB media without guessing its contents',()=>{expect(validateMedia({type:'video/mp4',size:0})).toMatch(/empty/);expect(validateMedia({type:'audio/mpeg',size:26*1024*1024})).toMatch(/25 MiB/);});
