import { execFileSync } from 'node:child_process';
import { chromium, type TestInfo } from '@playwright/test';

export function extractPackage(info: TestInfo) {
  const directory = info.outputPath('extension');
  execFileSync('unzip', ['-q', 'dist.zip', '-d', directory]);
  return directory;
}
export function launch(directory: string) {
  const executablePath = process.env.CHROME_EXECUTABLE_PATH;
  return chromium.launchPersistentContext('', {
    ...(executablePath ? { executablePath, headless: false } : { channel: 'chromium' }),
    args: [`--disable-extensions-except=${directory}`, `--load-extension=${directory}`],
  });
}
