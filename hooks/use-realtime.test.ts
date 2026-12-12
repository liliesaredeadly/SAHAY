// @vitest-environment jsdom
import {act,cleanup,renderHook} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {useRealtime} from './use-realtime';
const transport=vi.hoisted(()=>({handlers:new Map<string,(payload:any)=>void>(),status:undefined as undefined|((status:string)=>void),remove:vi.fn()}));
vi.mock('../lib/supabase/env',()=>({isSupabaseConfigured:()=>true}));
vi.mock('../lib/supabase/browser',()=>({createClient:()=>({channel:()=>{const channel={on:(_event:string,filter:{table:string},callback:(payload:any)=>void)=>{transport.handlers.set(filter.table,callback);return channel;},subscribe:(callback:(status:string)=>void)=>{transport.status=callback;return channel;}};return channel;},removeChannel:transport.remove})}));
afterEach(()=>{cleanup();vi.useRealTimers();transport.handlers.clear();transport.remove.mockClear();});
it('reports disconnects, coalesces changed incident IDs, resyncs after reconnect and closes the subscription',async()=>{
 vi.useFakeTimers();const changed=vi.fn();const {result,unmount}=renderHook(()=>useRealtime(changed));expect(result.current).toBe('connecting');
 act(()=>transport.status?.('SUBSCRIBED'));expect(result.current).toBe('connected');expect(changed).toHaveBeenCalledTimes(1);changed.mockClear();
 act(()=>{transport.handlers.get('incidents')?.({table:'incidents',new:{id:'one'}});transport.handlers.get('humanitarian_needs')?.({table:'humanitarian_needs',new:{incident_id:'one'}});transport.handlers.get('original_reports')?.({table:'original_reports',new:{incident_id:'two'}});});
 await act(()=>vi.advanceTimersByTimeAsync(250));expect(changed).toHaveBeenCalledExactlyOnceWith(['one','two']);
 act(()=>transport.status?.('CHANNEL_ERROR'));expect(result.current).toBe('reconnecting');act(()=>transport.status?.('SUBSCRIBED'));expect(changed).toHaveBeenLastCalledWith();
 unmount();expect(transport.remove).toHaveBeenCalledTimes(1);
});
