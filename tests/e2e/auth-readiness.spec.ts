import {expect, test} from '@playwright/test';

for (const path of ['/login', '/register', '/forgot-password', '/reset-password']) {
  test(`${path} accepts input only after hydration`, async ({page, baseURL}) => {
    const origin = new URL(baseURL!).origin;
    let releaseScripts!: () => void;
    const gate = new Promise<void>(resolve => { releaseScripts = resolve; });
    let heldScripts = 0;
    let documentRequests = 0;
    let authRequests = 0;

    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.startsWith('/auth/v1/')) authRequests++;
      if (url.origin !== origin) return route.abort();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentRequests++;
      if (url.pathname.startsWith('/_next/static/') && url.pathname.endsWith('.js')) {
        heldScripts++;
        await gate;
      }
      await route.continue();
    });

    const submit = page.locator('form button[type="submit"]');
    const inputs = page.locator('form input');
    try {
      await page.goto(path, {waitUntil: 'commit'});
      await expect(submit).toBeVisible();
      const setupRequired = await page.getByText(/Connect Supabase to enable secure accounts/).isVisible();
      if (process.env.CI) {
        expect(setupRequired, 'CI must build and run with the nonfunctional public auth fixture configuration.').toBe(false);
      } else {
        test.skip(setupRequired, 'The build needs public Supabase configuration to enable account forms.');
      }
      await expect.poll(() => heldScripts).toBeGreaterThan(0);
      expect(await inputs.count()).toBeGreaterThan(0);
      for (const input of await inputs.all()) await expect(input).toBeDisabled({timeout: 1500});
      await expect(submit).toBeDisabled();
      await submit.click({force: true, noWaitAfter: true});
    } finally {
      releaseScripts();
    }

    // The cold browser still needs to download and execute every released script.
    await expect(submit).toBeEnabled({timeout: 15_000});
    for (const input of await inputs.all()) await expect(input).toBeEnabled();
    expect(documentRequests).toBe(1);
    expect(authRequests).toBe(0);
  });
}
