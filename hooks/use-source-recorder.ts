'use client';
import {useEffect, useRef, useState} from 'react';
import {validateMedia} from './media-validation';

export function useSourceRecorder(onRecorded: (file: File) => void) {
  const [recording, setRecording] = useState(false);
  const [pending, setPending] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const tracks = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const active = useRef(true);
  const opening = useRef(false);
  const revision = useRef(0);
  const clock = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callback = useRef(onRecorded);
  callback.current = onRecorded;

  const clear = () => {
    if (clock.current) clearInterval(clock.current);
    if (stopTimer.current) clearTimeout(stopTimer.current);
    clock.current = null;
    stopTimer.current = null;
  };
  const stopTracks = () => {
    tracks.current?.getTracks().forEach(track => track.stop());
    tracks.current = null;
  };
  const stop = () => {
    clear();
    const instance = recorder.current;
    if (instance && instance.state !== 'inactive') instance.stop();
    stopTracks();
  };

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      opening.current = false;
      revision.current++;
      stop();
      recorder.current = null;
    };
  }, []);

  const start = async (kind: 'video' | 'audio', includeAudio = false) => {
    if (opening.current || recorder.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Recording is unavailable in this browser. Choose a file instead.');
      return;
    }
    const token = ++revision.current;
    opening.current = true;
    setPending(true);
    setError(null);

    try {
      const source = await navigator.mediaDevices.getUserMedia({
        video: kind === 'video' ? {width: {ideal: 1280}, height: {ideal: 720}} : false,
        audio: kind === 'audio' || includeAudio,
      });
      if (!active.current || token !== revision.current) {
        source.getTracks().forEach(track => track.stop());
        return;
      }
      tracks.current = source;
      const formats = kind === 'video'
        ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
        : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const mimeType = formats.find(mime => MediaRecorder.isTypeSupported(mime));
      const instance = new MediaRecorder(source, mimeType ? {mimeType} : undefined);
      recorder.current = instance;
      const chunks: BlobPart[] = [];
      let bytes = 0;
      let tooLarge = false;
      let interrupted = false;
      const startedAt = performance.now();

      instance.ondataavailable = event => {
        if (recorder.current !== instance || interrupted || !event.data.size) return;
        bytes += event.data.size;
        if (bytes > 25 * 1024 * 1024) {
          tooLarge = true;
          stop();
        } else {
          chunks.push(event.data);
        }
      };
      instance.onerror = () => {
        if (recorder.current !== instance) return;
        interrupted = true;
        if (active.current) setError('Recording could not finish. Choose a file or try recording again.');
        stop();
      };
      instance.onstop = () => {
        if (recorder.current !== instance) return;
        clear();
        stopTracks();
        recorder.current = null;
        if (!active.current) return;
        setRecording(false);
        setStream(null);
        if (interrupted) return;
        if (tooLarge) {
          setError('The recording exceeded 25 MiB. Try a shorter source.');
          return;
        }
        if (!chunks.length) {
          setError('No recording was captured. Please try again.');
          return;
        }
        const mime = instance.mimeType.split(';')[0] || (kind === 'video' ? 'video/webm' : 'audio/webm');
        const extension = mime.includes('mp4') ? 'mp4' : 'webm';
        const file = new File(chunks, `synthetic-${kind}-${Date.now()}.${extension}`, {type: mime});
        const invalid = validateMedia(file, (performance.now() - startedAt) / 1000);
        if (invalid) setError(invalid);
        else callback.current(file);
      };

      instance.start(250);
      setStream(source);
      setRecording(true);
      setSeconds(0);
      clock.current = setInterval(() => setSeconds(Math.floor((performance.now() - startedAt) / 1000)), 200);
      stopTimer.current = setTimeout(stop, kind === 'video' ? 29_000 : 59_000);
    } catch {
      if (!active.current || token !== revision.current) return;
      stop();
      recorder.current = null;
      setError('Access could not start. Check browser permissions or choose a file instead.');
    } finally {
      if (active.current && token === revision.current) {
        opening.current = false;
        setPending(false);
      }
    }
  };
  return {recording, pending, stream, seconds, error, start, stop};
}
