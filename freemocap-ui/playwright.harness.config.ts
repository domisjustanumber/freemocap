import {defineConfig} from '@playwright/test';
// One set of committed baselines for each system, named <arg>-<platform>.png (win32, darwin), as Playwright
// names the default snapshots. The text renders differently on each OS also with these flags (UI-TEST-BASELINE.md).
// On a system with no set (linux), Playwright fails each compare as a missing snapshot. The darwin set is stale [NV].
export default defineConfig({
  testDir:'./e2e', testMatch:['ui-refactor-baseline.spec.ts','ui-refactor-surfaces.spec.ts'],
  timeout:90000, workers:1, retries:0,
  expect:{toHaveScreenshot:{threshold:0,maxDiffPixels:0}},
  outputDir:'../.test-artifacts/harness-results',
  snapshotPathTemplate:'{testDir}/visual-baselines/{arg}-{platform}{ext}',
  reporter:[['list'],['json',{outputFile:'../.test-artifacts/harness-results/results.json'}]],
  // The UI at the harness URL, with no Electron auto-start; it also builds the dist-electron of the Electron case.
  webServer:{command:'npm run dev',env:{VSCODE_DEBUG:'1'},url:process.env.UI_HARNESS_URL || 'http://127.0.0.1:7777',reuseExistingServer:true,timeout:120000},
  use:{
    viewport:{width:1280,height:720},locale:'en-US',timezoneId:'America/New_York',colorScheme:'dark',trace:'retain-on-failure',
    launchOptions:{args:['--font-render-hinting=none','--disable-lcd-text','--disable-font-subpixel-positioning','--force-color-profile=srgb','--force-device-scale-factor=1','--disable-gpu','--num-raster-threads=1','--disable-partial-raster']},
  },
});
