import {defineConfig} from '@playwright/test';
import base from './playwright.config';
// The benchmarks: they print their numbers and have no assertion, so the routine run (`npm run e2e`) skips them.
// One worker, so that no other test shares the machine with a measurement.
export default defineConfig({...base, testIgnore: [], testMatch: ['jpeg-throughput.spec.ts'], workers: 1, retries: 0,
  outputDir: '../.test-artifacts/bench-results', reporter: 'list'});
