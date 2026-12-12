// These codes identify a single draft on this device. They are never transmitted.
export function newRecoveryCode() {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2,'0')).join('');
  return hex.toUpperCase().match(/.{4}/g)!.join('-');
}

export async function recoveryOwner(value: string) {
  const code = value.replace(/[-\s]/g,'').toUpperCase();
  if (!/^[A-F0-9]{16}$/.test(code)) throw new Error('Enter the 16-character recovery code shown when you saved the report.');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return 'offline-draft:' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,'0')).join('');
}
