import {expect, test} from '@playwright/test';

test('the priority queue shows triage status and reorders after an assessment', async ({page}) => {
  await page.goto('/demo');
  const queue = page.getByRole('region', {name: 'Priority queue'});
  const rows = queue.getByRole('listitem');
  await expect(rows.first()).toContainText('Critical · Immediate danger');
  await expect(rows.first()).toContainText('To verify');
  await expect(rows.filter({hasText: 'Drinking water request'})).toContainText('Confirmed');
  await queue.getByRole('button', {name: /Shelter assistance/}).click();
  const review = page.getByRole('dialog', {name: 'Review incident'});
  await review.getByRole('button', {name: 'Edit assessment'}).click();
  const edit = page.getByRole('dialog', {name: 'Edit operator assessment'});
  await edit.getByLabel('Overall severity').selectOption('S0');
  await edit.getByLabel('Reason / operator notes').fill('Synthetic exercise confirms immediate danger.');
  await edit.getByRole('button', {name: 'Save assessment'}).click();
  await expect(edit).toHaveCount(0);
  await expect(review.getByRole('heading', {name: 'Shelter assistance'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rows.nth(1)).toContainText('Shelter assistance');
  await expect(rows.nth(1)).toContainText('Critical · Immediate danger');
});

test('focus reader follows the filtered queue and returns to its launcher', async ({page}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/demo');
  const actions = page.getByRole('group', {name: 'Feed actions'}).getByRole('button');
  await expect(actions).toHaveText(['New report', 'Add media', 'Focus view']);
  await actions.first().focus();
  await page.keyboard.press('Tab');
  await expect(actions.nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(actions.last()).toBeFocused();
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
  const heading = page.getByRole('heading', {name: 'Incident feed'});
  await expect(heading).toBeVisible();
  const headingBottom = await heading.evaluate(el => el.getBoundingClientRect().bottom);
  const buttons = page.getByRole('group', {name: 'Feed actions'}).getByRole('button');
  const boxes = await buttons.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().toJSON()));
  expect(boxes).toHaveLength(3);
  for (const box of boxes) {
    expect(box.top).toBeGreaterThanOrEqual(headingBottom);
    expect(box.top).toBeCloseTo(boxes[0].top);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(boxes[0].right).toBeLessThanOrEqual(boxes[1].left);
  expect(boxes[1].right).toBeLessThanOrEqual(boxes[2].left);
  expect(boxes[2].right).toBeLessThanOrEqual(320);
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
