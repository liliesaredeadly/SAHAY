import {defineConfig} from '@playwright/test';
import {fileURLToPath} from 'node:url';
import base from '../../playwright.config';

export default defineConfig(base,{
  testDir:fileURLToPath(new URL('./playwright-lifecycle/',import.meta.url)),
  outputDir:fileURLToPath(new URL('../../.data/playwright-lifecycle-results/',import.meta.url)),
  timeout:30_000,
});
