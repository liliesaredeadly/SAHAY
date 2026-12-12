// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {MediaAttachment} from './media-attachment';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('lets a failed private image obtain a fresh URL',async()=>{
 let reads=0;vi.stubGlobal('fetch',async()=>Response.json({url:'https://example.test/'+(++reads)}));
 render(<MediaAttachment asset={{id:'image',reportId:'r',kind:'image',status:'ready',filename:'photo.jpg',mime:'image/jpeg',bytes:5,durationSeconds:null,playbackUrl:null,transcript:null,error:null}}/>);
 const image=await screen.findByRole('img');fireEvent.error(image);
 fireEvent.click(await screen.findByRole('button',{name:'Refresh private link'}));
 await waitFor(()=>expect(image.getAttribute('src')).toBe('https://example.test/2'));
});
