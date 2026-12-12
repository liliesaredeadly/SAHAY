import {build} from 'esbuild';

await build({
  entryPoints:['domains/reporting/offline-capture.ts'],
  outfile:'public/offline-capture.js',
  bundle:true, minify:true, platform:'browser', format:'iife', target:'es2022',
  legalComments:'none',
});
