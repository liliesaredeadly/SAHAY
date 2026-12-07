(() => {
  'use strict';

  const MAX_BYTES = 25 * 1024 * 1024;
  const MAX_SECONDS = 30;
  let dialog, ui, clip, objectURL, stream, recorder;
  let revision = 0, pendingPermission = false, finishing = false;
  let stopTimer, clockTimer, metadataTimer, recordingStarted = 0;
  let previousFocus;

  const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
  const stopTracks = () => {
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
  };
  const clearTimers = () => {
    clearTimeout(stopTimer);
    clearInterval(clockTimer);
    clearTimeout(metadataTimer);
  };
  const announce = (message = '', error = false) => {
    ui.status.textContent = message;
    ui.status.classList.toggle('sm-error', error);
  };
  const refresh = () => {
    const busy = pendingPermission || finishing || Boolean(recorder && recorder.state !== 'inactive');
    ui.choose.disabled = busy;
    ui.file.disabled = busy;
    ui.record.disabled = busy || !canRecord();
    ui.audio.disabled = busy || !canRecord();
    ui.add.disabled = !clip || busy;
    ui.stop.hidden = !recorder || recorder.state === 'inactive';
    ui.stop.disabled = finishing;
  };
  const disposeSource = () => {
    revision += 1;
    clearTimers();
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
      if (recorder.state !== 'inactive') {
        try { recorder.stop(); } catch (_) { /* Already stopped. */ }
      }
    }
    recorder = null;
    stopTracks();
    pendingPermission = finishing = false;
    clip = null;
    ui.video.pause();
    ui.video.onloadedmetadata = ui.video.onerror = null;
    ui.video.srcObject = null;
    ui.video.removeAttribute('src');
    ui.video.load();
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
    ui.video.hidden = true;
    ui.placeholder.hidden = false;
    ui.metadata.hidden = true;
    ui.clock.hidden = true;
    refresh();
  };
  const fail = message => {
    disposeSource();
    announce(message, true);
  };
  const reset = () => {
    disposeSource();
    ui.file.value = '';
    ui.caption.value = '';
    ui.location.value = '';
    ui.audio.checked = false;
    announce();
  };
  const showClip = (blob, fileName, recordedDuration) => {
    const token = revision;
    const type = blob.type.split(';')[0];
    objectURL = URL.createObjectURL(blob);
    ui.placeholder.hidden = true;
    ui.video.hidden = false;
    ui.video.controls = true;
    ui.video.muted = false;
    ui.video.srcObject = null;
    ui.video.src = objectURL;
    announce('Checking the local clip…');
    ui.video.onloadedmetadata = () => {
      if (token !== revision) return;
      clearTimeout(metadataTimer);
      // Some MediaRecorder WebM files omit duration; use the measured recording time.
      const duration = Number.isFinite(ui.video.duration) ? ui.video.duration : recordedDuration;
      if (!Number.isFinite(duration) || duration <= 0 || !ui.video.videoWidth || !ui.video.videoHeight) {
        fail('The video metadata could not be read. Try another MP4, WebM or Ogg clip.');
        return;
      }
      if (duration > MAX_SECONDS) {
        fail('This clip is longer than 30 seconds. Choose a shorter clip.');
        return;
      }
      clip = { blob, fileName, duration };
      ui.fileName.textContent = fileName;
      ui.fileDetails.textContent = `${type.replace('video/', '').toUpperCase() || 'VIDEO'} · ${(blob.size / (1024 * 1024)).toFixed(1)} MiB · ${duration.toFixed(1)} seconds · ${ui.video.videoWidth} × ${ui.video.videoHeight}`;
      ui.metadata.hidden = false;
      announce('Ready for a local, unassessed report.');
      refresh();
    };
    ui.video.onerror = () => {
      if (token === revision) fail('This browser could not play the clip. Try another MP4, WebM or Ogg video.');
    };
    metadataTimer = setTimeout(() => {
      if (token === revision && !clip) fail('The video metadata could not be read. Try another clip.');
    }, 10000);
    ui.video.load();
    refresh();
  };
  const upload = file => {
    disposeSource();
    if (!file) return;
    const mime = file.type.split(';')[0].toLowerCase();
    const accepted = ['video/mp4', 'video/webm', 'video/ogg'].includes(mime)
      || (!mime && /\.(mp4|webm|ogv|ogg)$/i.test(file.name));
    if (!accepted) return announce('Choose an MP4, WebM or Ogg video file.', true);
    if (!file.size) return announce('This file is empty. Choose a video clip.', true);
    if (file.size > MAX_BYTES) return announce('This file is larger than 25 MiB. Choose a smaller clip.', true);
    showClip(file, file.name);
  };
  const recordingOptions = () => {
    if (!MediaRecorder.isTypeSupported) return {};
    const mimeType = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4', 'video/ogg']
      .find(type => MediaRecorder.isTypeSupported(type));
    return mimeType ? { mimeType } : {};
  };
  const record = async () => {
    if (pendingPermission || finishing || (recorder && recorder.state !== 'inactive')) return;
    if (!canRecord()) return announce('Recording is unavailable here. Upload a video file instead.', true);
    const audio = ui.audio.checked;
    disposeSource();
    const token = revision;
    pendingPermission = true;
    announce('Waiting for camera permission… You can close this dialog at any time.');
    refresh();
    try {
      const grantedStream = await navigator.mediaDevices.getUserMedia({ video: true, audio });
      if (token !== revision || !dialog.open) {
        grantedStream.getTracks().forEach(track => track.stop());
        return;
      }
      stream = grantedStream;
      pendingPermission = false;
      const chunks = [];
      let bytes = 0, tooLarge = false, duration = 0;
      const activeRecorder = new MediaRecorder(stream, recordingOptions());
      recorder = activeRecorder;
      const finish = () => {
        if (token !== revision || finishing || activeRecorder.state === 'inactive') return;
        finishing = true;
        duration = (performance.now() - recordingStarted) / 1000;
        clearTimeout(stopTimer);
        clearInterval(clockTimer);
        announce('Preparing your local preview…');
        try { activeRecorder.stop(); } catch (_) { fail('Recording could not finish. Upload a video file instead.'); }
        stopTracks();
        refresh();
      };
      activeRecorder.ondataavailable = event => {
        if (token !== revision || !event.data.size) return;
        bytes += event.data.size;
        if (bytes > MAX_BYTES) {
          tooLarge = true;
          finish();
        } else {
          chunks.push(event.data);
        }
      };
      activeRecorder.onerror = () => {
        if (token === revision) fail('Recording failed. You can upload a video file instead.');
      };
      activeRecorder.onstop = () => {
        if (token !== revision) return;
        clearTimers();
        stopTracks();
        if (!duration) duration = (performance.now() - recordingStarted) / 1000;
        recorder = null;
        finishing = false;
        ui.video.srcObject = null;
        ui.clock.hidden = true;
        if (tooLarge) return fail('The recording exceeded 25 MiB. Try a shorter clip or upload a smaller file.');
        if (!chunks.length) return fail('No video was recorded. Try again or upload a video file.');
        if (duration > MAX_SECONDS) return fail('The recording exceeded 30 seconds. Try again or upload a shorter clip.');
        const mimeType = activeRecorder.mimeType || chunks[0].type || 'video/webm';
        const blob = new Blob(chunks, { type: mimeType });
        const extension = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogv' : 'webm';
        showClip(blob, `synthetic-clip-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`, duration);
      };
      ui.placeholder.hidden = true;
      ui.video.hidden = false;
      ui.video.controls = false;
      ui.video.muted = true;
      ui.video.srcObject = stream;
      ui.video.play().catch(() => {});
      activeRecorder.start(1000);
      recordingStarted = performance.now();
      ui.clock.hidden = false;
      const updateClock = () => {
        const seconds = Math.min(MAX_SECONDS, Math.floor((performance.now() - recordingStarted) / 1000));
        ui.clock.textContent = `Recording · 00:${String(seconds).padStart(2, '0')} / 00:30`;
      };
      updateClock();
      clockTimer = setInterval(updateClock, 200);
      // Leave a small margin for encoder finalization before the 30-second limit.
      stopTimer = setTimeout(finish, (MAX_SECONDS - 0.5) * 1000);
      ui.stop.onclick = finish;
      announce(audio ? 'Recording with camera and microphone.' : 'Recording with camera only. Audio is off.');
      refresh();
    } catch (_) {
      if (token === revision) fail('Camera recording could not start. Check browser permissions or upload a video file instead.');
    }
  };
  const close = () => { if (dialog?.open) dialog.close(); };

  const create = () => {
    const style = document.createElement('style');
    style.textContent = `
      #sahay-media-dialog{color:#161616;background:#fff;border:1px solid #e6e6e6;border-radius:24px;padding:0;width:min(560px,calc(100vw - 28px));max-height:calc(100dvh - 28px);box-shadow:0 24px 90px #0003;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
      #sahay-media-dialog::backdrop{background:#17171780;backdrop-filter:blur(4px)}
      #sahay-media-dialog *{box-sizing:border-box}#sahay-media-dialog [hidden]{display:none!important}
      #sahay-media-dialog .sm-body{padding:26px;overflow:auto}#sahay-media-dialog .sm-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:18px}
      #sahay-media-dialog h2{font-size:23px;letter-spacing:-.7px;line-height:1.2;margin:0 0 6px;font-weight:700}#sahay-media-dialog p{margin:0;color:#737373}
      #sahay-media-dialog button{font:inherit;font-weight:650;cursor:pointer;border:1px solid #ddd;border-radius:11px;padding:10px 14px;background:white;color:#191919}
      #sahay-media-dialog button:hover{background:#f5f5f5}#sahay-media-dialog button:disabled{cursor:default;opacity:.42}#sahay-media-dialog :focus-visible{outline:3px solid #677fff;outline-offset:3px}
      #sahay-media-dialog .sm-close{padding:0;border:0;font-size:25px;line-height:30px;width:32px;flex-shrink:0;background:#f4f4f4;border-radius:50%;font-weight:400}
      #sahay-media-dialog .sm-notice{border:1px solid #e9e9e9;background:#f7f7f7;border-radius:10px;padding:10px 12px;font-size:12px;color:#555;margin-bottom:18px}
      #sahay-media-dialog .sm-actions{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}#sahay-media-dialog .sm-audio{display:flex;gap:8px;align-items:center;color:#666;font-size:12px;margin-bottom:16px}#sahay-media-dialog .sm-audio input{accent-color:#161616}
      #sahay-media-dialog .sm-preview{background:#f5f5f5;border:1px solid #ededed;border-radius:14px;overflow:hidden;position:relative;min-height:160px;display:grid;place-items:center}
      #sahay-media-dialog .sm-placeholder{text-align:center;padding:35px 20px;color:#787878;font-size:12px}#sahay-media-dialog .sm-placeholder strong{display:block;font-size:14px;color:#444;margin-bottom:5px}
      #sahay-media-dialog video{display:block;width:100%;max-height:300px;background:#121212;object-fit:contain}#sahay-media-dialog .sm-clock{position:absolute;top:10px;left:10px;background:#a72929;color:white;padding:5px 9px;border-radius:7px;font-size:12px;font-variant-numeric:tabular-nums}
      #sahay-media-dialog .sm-stop{background:#a72929;color:#fff;border-color:#a72929}#sahay-media-dialog .sm-stop:hover{background:#8e2020}
      #sahay-media-dialog .sm-metadata{margin-top:10px;overflow-wrap:anywhere}#sahay-media-dialog .sm-filename{font-size:12px;font-weight:650}#sahay-media-dialog .sm-details{font-size:11px;color:#777;margin-top:2px}
      #sahay-media-dialog .sm-status{min-height:20px;margin:10px 0 14px;font-size:12px;color:#666}#sahay-media-dialog .sm-status.sm-error{color:#b3261e}
      #sahay-media-dialog .sm-field{display:block;margin-top:12px;font-size:12px;font-weight:650}#sahay-media-dialog .sm-field span{color:#858585;font-weight:400}
      #sahay-media-dialog textarea,#sahay-media-dialog input[type=text]{display:block;resize:vertical;width:100%;margin-top:6px;border:1px solid #dedede;border-radius:10px;padding:10px 12px;font:inherit;font-size:14px;line-height:1.5;color:#222;background:#fff}#sahay-media-dialog textarea{min-height:72px}
      #sahay-media-dialog .sm-review{font-size:11px;margin:14px 0;color:#777}#sahay-media-dialog .sm-footer{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}#sahay-media-dialog .sm-add{background:#171717;color:#fff;border-color:#171717}#sahay-media-dialog .sm-add:hover{background:#333}
      @media(max-width:480px){#sahay-media-dialog .sm-body{padding:20px}#sahay-media-dialog h2{font-size:21px}#sahay-media-dialog .sm-notice{font-size:11px}#sahay-media-dialog .sm-footer button{flex:1}}
    `;
    document.head.append(style);
    dialog = document.createElement('dialog');
    dialog.id = 'sahay-media-dialog';
    dialog.setAttribute('aria-labelledby', 'sm-title');
    dialog.setAttribute('aria-describedby', 'sm-notice');
    dialog.innerHTML = `
      <div class="sm-body">
        <div class="sm-header"><div><h2 id="sm-title">New video report</h2><p>Share a synthetic incident clip for review.</p></div><button type="button" class="sm-close" aria-label="Close video report">×</button></div>
        <div class="sm-notice" id="sm-notice">Synthetic clips only · Local preview · Nothing is uploaded</div>
        <input class="sm-file" type="file" accept="video/mp4,video/webm,video/ogg,.mp4,.webm,.ogv,.ogg" hidden>
        <div class="sm-actions"><button type="button" class="sm-choose">Choose video</button><button type="button" class="sm-record">Record clip</button><button type="button" class="sm-stop" hidden>Stop recording</button></div>
        <label class="sm-audio"><input class="sm-audio-input" type="checkbox"> Include microphone audio when recording</label>
        <div class="sm-preview"><div class="sm-placeholder"><strong>Your clip stays on this device</strong>MP4, WebM or Ogg · Up to 25 MiB · Up to 30 seconds</div><video playsinline preload="metadata" hidden></video><span class="sm-clock" hidden></span></div>
        <div class="sm-metadata" hidden><div class="sm-filename"></div><div class="sm-details"></div></div>
        <div class="sm-status" role="status" aria-live="polite"></div>
        <label class="sm-field" for="sm-caption">Caption <span>· Optional</span><textarea id="sm-caption" maxlength="280" placeholder="Describe what you are reporting"></textarea></label>
        <label class="sm-field" for="sm-location">Reported location <span>· Optional</span><input id="sm-location" type="text" maxlength="140" placeholder="Unknown if not provided" autocomplete="off"></label>
        <p class="sm-review">Added clips are unassessed. An operator must review them. Missing details remain Unknown.</p>
        <div class="sm-footer"><button type="button" class="sm-cancel">Cancel</button><button type="button" class="sm-add" disabled>Add video report</button></div>
      </div>`;
    document.body.append(dialog);
    const find = selector => dialog.querySelector(selector);
    ui = {
      file: find('.sm-file'), choose: find('.sm-choose'), record: find('.sm-record'), stop: find('.sm-stop'),
      audio: find('.sm-audio-input'), video: find('video'), placeholder: find('.sm-placeholder'), clock: find('.sm-clock'),
      metadata: find('.sm-metadata'), fileName: find('.sm-filename'), fileDetails: find('.sm-details'), status: find('.sm-status'),
      caption: find('#sm-caption'), location: find('#sm-location'), add: find('.sm-add')
    };
    ui.choose.addEventListener('click', () => ui.file.click());
    ui.file.addEventListener('change', () => {
      const file = ui.file.files[0];
      ui.file.value = '';
      if (file) upload(file);
    });
    ui.record.addEventListener('click', record);
    find('.sm-close').addEventListener('click', close);
    find('.sm-cancel').addEventListener('click', close);
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('close', () => {
      reset();
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
    });
    ui.add.addEventListener('click', () => {
      if (!clip || ui.add.disabled) return;
      const detail = {
        url: objectURL, blob: clip.blob, fileName: clip.fileName, duration: clip.duration,
        caption: ui.caption.value.trim() || 'Unknown', location: ui.location.value.trim() || 'Unknown'
      };
      // The consumer owns the submitted URL and must revoke it when its report is removed.
      objectURL = null;
      close();
      window.dispatchEvent(new CustomEvent('sahay:media-ready', { detail }));
    });
    const cleanup = () => { if (ui) disposeSource(); };
    window.addEventListener('pagehide', cleanup);
    window.addEventListener('beforeunload', cleanup);
  };

  window.SahayMedia = Object.freeze({
    open() {
      if (!dialog) create();
      if (dialog.open) return;
      previousFocus = document.activeElement;
      reset();
      dialog.showModal();
      if (!canRecord()) announce('Recording is unavailable in this browser. You can upload a video file.');
      ui.choose.focus();
    }
  });
})();
