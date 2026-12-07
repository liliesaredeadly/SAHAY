import {expect, test} from '@playwright/test';

test('focus reader follows the filtered queue and returns to its launcher', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demo');
  const filter = page.getByRole('group', {name: 'Incident filters'});
  await filter.getByRole('button', {name: 'Critical', exact: true}).click();
  const launch = page.getByRole('button', {name: 'Focus view', exact: true});
  await launch.click();
  const reader = page.getByRole('dialog', {name: 'Focus view'});
  await expect(reader.getByText('Report 1 of 2')).toBeVisible();
  await expect(reader.getByRole('button', {name: 'Previous report'})).toBeDisabled();
  await reader.getByRole('button', {name: 'Next report'}).click();
  await expect(reader.getByRole('heading', {name: 'Medical assistance requested'})).toBeVisible();
  await expect(reader.getByRole('button', {name: 'Next report'})).toBeDisabled();
  await reader.getByRole('button', {name: 'Previous report'}).click();
  await expect(reader.getByRole('heading', {name: 'Water rising near school'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(reader).toHaveCount(0);
  await expect(launch).toBeFocused();
  await page.getByRole('button', {name: 'Clear filters'}).click();
  const search = page.getByRole('searchbox', {name: 'Search incidents'});
  await search.fill('immediate safety assessment');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article', {name: 'Water rising near school'})).toBeVisible();
  await search.fill('nonexistent scenario');
  await expect(launch).toBeDisabled();
  await expect(page.getByText('No incidents in this view.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('media shortcut opens capture and review stays on the selected report', async ({page}) => {
  await page.goto('/demo');
  await page.getByRole('button', {name: 'Add media', exact: true}).click();
  await expect(page.getByLabel('Choose source attachments')).toBeAttached();
  const nav = page.getByRole('navigation', {name: /workspace navigation/i}).filter({visible:true});
  await nav.getByRole('button', {name: 'Incident feed'}).click();
  await page.getByRole('button', {name: 'Focus view', exact: true}).click();
  const focus = page.getByRole('dialog', {name: 'Focus view'});
  await focus.getByRole('button', {name: 'Next report'}).click();
  await focus.getByRole('button', {name: 'Review report'}).click();
  const detail = page.getByRole('region', {name: 'Incident detail'});
  await expect(detail.getByRole('heading', {name: 'Medical assistance requested'})).toBeVisible();
  await detail.getByRole('button', {name: 'Edit assessment'}).click();
  await expect(page.getByRole('dialog', {name: 'Edit operator assessment'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', {name: 'Edit operator assessment'})).toHaveCount(0);
  await expect(detail.getByRole('button', {name: 'Edit assessment'})).toBeFocused();
});

test('compact screen supports reduced motion and all navigation controls', async ({page}) => {
  await page.setViewportSize({width: 320, height: 720});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/demo');
  await expect(page.getByRole('heading', {name: 'Incident feed'})).toBeVisible();
  const overflows = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(await overflows()).toBe(false);
  const nav = page.getByRole('navigation', {name: 'Mobile workspace navigation'});
  await nav.getByRole('button', {name: 'Trust & transparency'}).click();
  await expect(nav.getByRole('button', {name: 'Trust & transparency'})).toHaveAttribute('aria-current', 'page');
  expect(await overflows()).toBe(false);
});

test('plays the labelled demo clip and a locally submitted video from their feed cards', async ({page}) => {
  await page.goto('/demo');
  const launch = page.getByRole('button', {name: 'Play demo clip'});
  await launch.click();
  const demoClip = page.getByRole('dialog', {name: 'Demo clip'});
  await expect(demoClip.getByText(/Animated AI-generated photograph/)).toBeVisible();
  await expect.poll(() => demoClip.locator('video').evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(launch).toBeFocused();

  await page.getByRole('button', {name: 'Add media', exact: true}).click();
  await page.getByLabel('Choose source attachments').setInputFiles('public/field/river-study.mp4');
  await page.getByRole('button', {name: 'Add synthetic source'}).click();
  await page.getByRole('button', {name: 'Return to synthetic feed'}).click();
  const card = page.getByRole('article', {name: 'New synthetic report · Unassessed'});
  await card.getByRole('button', {name: /Play video/}).click();
  const player = page.getByRole('dialog', {name: 'Source attachment'}).locator('video');
  await expect(player).toHaveAttribute('src', /^blob:/);
  await expect.poll(() => player.evaluate(video => (video as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
});
