// @vitest-environment jsdom
import {act, cleanup, renderHook} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {useSourceRecorder} from './use-source-recorder';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('releases the camera and allows another attempt after the recorder fails to start', async () => {
  const stop = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({getTracks: () => [{stop}]});
  const start = vi.fn().mockImplementationOnce(() => {throw new DOMException('Camera interrupted.', 'NotSupportedError');});
  vi.stubGlobal('navigator', {mediaDevices: {getUserMedia}});
  vi.stubGlobal('MediaRecorder', class {
    static isTypeSupported = () => true;
    state = 'inactive';
    start() {
      start();
      this.state = 'recording';
    }
    stop() {this.state = 'inactive';}
  });
  const onRecorded = vi.fn();
  const {result} = renderHook(() => useSourceRecorder(onRecorded));

  await act(() => result.current.start('video'));
  expect(stop).toHaveBeenCalledOnce();
  expect(result.current.error).toContain('Access could not start');
  expect(result.current.recording).toBe(false);
  expect(result.current.stream).toBeNull();
  expect(onRecorded).not.toHaveBeenCalled();

  await act(() => result.current.start('video'));
  expect(result.current.recording).toBe(true);
  expect(start).toHaveBeenCalledTimes(2);
});
