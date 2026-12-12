export function notificationConfig(env:NodeJS.ProcessEnv=process.env) {
  const publicKey=env.WEATHER_VAPID_PUBLIC?.trim() || '';
  const push=Boolean(/^[\w-]{87}$/.test(publicKey) && /^[\w-]{43}$/.test(env.WEATHER_VAPID_PRIVATE||'') &&
    /^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(env.WEATHER_VAPID_SUBJECT||''));
  const sms=Boolean(/^AC[a-f\d]{32}$/i.test(env.WEATHER_TWILIO_ACCOUNT||'') && env.WEATHER_TWILIO_TOKEN &&
    /^MG[a-f\d]{32}$/i.test(env.WEATHER_TWILIO_SERVICE||''));
  return {pushPublicKey:push?publicKey:null,smsAvailable:sms,geocodingAvailable:Boolean(env.GOOGLE_GEOCODING_KEY)};
}

export function supportedPushEndpoint(value:unknown) {
  if (typeof value!=='string'||value.length>2048) return false;
  try {
    const url=new URL(value);
    return url.protocol==='https:' && !url.username && !url.password && !url.port && !url.hash && url.pathname.length>1 &&
      /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)$/.test(url.hostname);
  } catch {return false;}
}
