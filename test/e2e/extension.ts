import { execFileSync } from 'node:child_process';
import { chromium, expect, type TestInfo, type Worker } from '@playwright/test';

export function extractPackage(info: TestInfo) {
  const directory = info.outputPath('extension');
  execFileSync('unzip', ['-q', 'dist.zip', '-d', directory]);
  return directory;
}

export async function launch(directory: string, profile = '') {
  const executablePath = process.env.CHROME_EXECUTABLE_PATH;
  const headless = process.env.HEADED !== '1';
  // Chrome 126 still selects the extension-less legacy shell for bare --headless.
  const useNewHeadless = headless && Boolean(executablePath);
  const context = await chromium.launchPersistentContext(profile, {
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    headless,
    ignoreDefaultArgs: useNewHeadless ? ['--headless'] : [],
    args: [
      ...(useNewHeadless ? ['--headless=new'] : []),
      `--disable-extensions-except=${directory}`,
      `--load-extension=${directory}`,
    ],
  });

  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const session = await context.newCDPSession(page);
    try {
      const { product, userAgent } = await session.send('Browser.getVersion');
      const expectedMajor = process.env.CHROME_MAJOR;
      if (expectedMajor) expect(product.split('/')[1]?.split('.')[0], product).toBe(expectedMajor);
      expect(userAgent.includes('HeadlessChrome/'), userAgent).toBe(headless);
    } finally {
      await session.detach();
    }
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function startExtension(directory: string, profile = '') {
  const context = await launch(directory, profile);
  try {
    const isBackground = (worker: Worker) =>
      /^chrome-extension:\/\/[a-p]{32}\/background\.js$/.test(worker.url());
    const worker =
      context.serviceWorkers().find(isBackground) ??
      (await context.waitForEvent('serviceworker', { predicate: isBackground, timeout: 15000 }));
    await expect
      .poll(() => worker.evaluate(() => chrome.runtime?.getManifest().name))
      .toBe('Adaptive Dark');
    return { context, worker };
  } catch (error) {
    await context.close();
    throw error;
  }
}
