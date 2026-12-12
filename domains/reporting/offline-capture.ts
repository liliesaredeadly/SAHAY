import {saveOffline} from './offline-store';
import {newRecoveryCode, recoveryOwner} from './offline-recovery';

const form = document.querySelector<HTMLFormElement>('#capture')!;
const text = document.querySelector<HTMLTextAreaElement>('#message')!;
const landmark = document.querySelector<HTMLInputElement>('#landmark')!;
const save = document.querySelector<HTMLButtonElement>('#save')!;
const status = document.querySelector<HTMLElement>('#status')!;
const result = document.querySelector<HTMLElement>('#saved')!;
const recovery = document.querySelector<HTMLElement>('#code')!;
const returnLink = document.querySelector<HTMLAnchorElement>('#dashboard')!;
let saving = false;

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving || !result.hidden) return;
  if (!text.value.trim()) {status.textContent = 'Describe what happened before saving.'; text.focus(); return;}
  saving = true;
  save.disabled = true;
  text.readOnly = true;
  landmark.readOnly = true;
  status.textContent = 'Saving on this device…';
  try {
    const code = newRecoveryCode();
    await saveOffline(await recoveryOwner(code),crypto.randomUUID(),{
      text:text.value, reportedLocation:landmark.value || null, files:[],
    });
    text.value = ''; landmark.value = '';
    form.hidden = true; result.hidden = false;
    recovery.textContent = code;
    status.textContent = 'Saved on this device. Awaiting delivery.';
    recovery.focus();
  } catch (cause) {
    status.textContent = cause instanceof Error ? cause.message : 'Could not save this report. Keep the form open and retry.';
  } finally {
    saving = false; save.disabled = false; text.readOnly = false; landmark.readOnly = false;
  }
});

document.querySelector('#another')!.addEventListener('click', () => {
  recovery.textContent = ''; result.hidden = true; form.hidden = false; status.textContent = ''; text.focus();
});
const safeToReload = () => !saving && result.hidden && !text.value && !landmark.value;
let checking = false;
async function reconnect() {
  if (!navigator.onLine || checking) return;
  checking = true;
  try {
    const response = await fetch('/api/health',{cache:'no-store',credentials:'omit'});
    if (response.ok) {
      if (safeToReload()) location.reload();
      else returnLink.hidden = false;
    }
  } catch { /* Keep editing without a connection. */ }
  finally {checking = false;}
}
window.addEventListener('online', reconnect);
window.addEventListener('offline', () => {returnLink.hidden = true;});
window.setInterval(reconnect,3000);
