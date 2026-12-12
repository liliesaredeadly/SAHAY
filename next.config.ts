import type { NextConfig } from 'next';
const config:NextConfig={
  poweredByHeader:false,
  outputFileTracingIncludes:{'/api/locations':['./domains/locations/india-postal.sqlite'],'/api/weather/area':['./domains/locations/india-postal.sqlite'],'/api/trust':['./.runtime-eval/results.json']},
  devIndicators:false,
  serverExternalPackages:['@ffmpeg-installer/ffmpeg','ffprobe-static'],
  async headers(){const developmentEval=process.env.NODE_ENV==='development'?" 'unsafe-eval'":'';return [{source:'/:path*',headers:[
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'same-origin'},
    {key:'X-Frame-Options',value:'DENY'},
    {key:'Permissions-Policy',value:'camera=(self), microphone=(self), geolocation=(self)'},
    {key:'Content-Security-Policy',value:`default-src 'self'; script-src 'self' 'unsafe-inline'${developmentEval}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.supabase.co; media-src 'self' blob: https://*.supabase.co; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.supabase.in wss://*.supabase.in; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`},
  ]}]},
};
export default config;
