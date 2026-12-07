// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Composer } from './Composer';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it('keeps an oversized video out of the upload flow and explains the error',async()=>{
 render(<Composer initialMode="video" onClose={vi.fn()} onCreated={vi.fn()} />);
 const file = new File(['clip'],'clip.mp4',{type:'video/mp4'});
 Object.defineProperty(file,'size',{value:26*1024*1024});
 fireEvent.change(screen.getByLabelText('Choose video'),{target:{files:[file]}});
 expect(await screen.findByRole('alert')).toHaveTextContent('25 MiB');
 expect(screen.getByRole('button',{name:'Add video report'})).toBeDisabled();
});
it('shows server upload failures without claiming a report was added',async()=>{
 class FailedUpload {
  upload = {}; status=413; responseText=JSON.stringify({error:{code:'VIDEO_TOO_LARGE',message:'Video rejected by server'}});
  open(){};setRequestHeader(){};abort(){};
  send(){queueMicrotask(()=>{(this as unknown as {onload:()=>void}).onload();});}
 }
 vi.stubGlobal('XMLHttpRequest',FailedUpload);
 vi.stubGlobal('URL',{createObjectURL:()=> 'blob:test',revokeObjectURL:vi.fn()});
 const onCreated=vi.fn();
 render(<Composer initialMode="video" onClose={vi.fn()} onCreated={onCreated} />);
 fireEvent.change(screen.getByLabelText('Choose video'),{target:{files:[new File(['clip'],'clip.mp4',{type:'video/mp4'})]}});
 Object.defineProperty(screen.getByLabelText('Video preview'),'duration',{value:12,configurable:true});
 fireEvent.loadedMetadata(screen.getByLabelText('Video preview'));
 fireEvent.click(screen.getByRole('button',{name:'Add video report'}));
 await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Video rejected by server'));
 expect(onCreated).not.toHaveBeenCalled();
});
