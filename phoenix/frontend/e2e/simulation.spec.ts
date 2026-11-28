import { expect, test } from '@playwright/test';

test('opens the jury demo from Telegram and keeps section navigation working', async ({ page }) => {
  await page.route('https://telegram.org/js/telegram-web-app.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.Telegram = { WebApp: {
      ready: () => document.documentElement.dataset.telegramReady = 'true',
      expand: () => document.documentElement.dataset.telegramExpanded = 'true'
    } };`,
  }));

  await page.goto('/?view=demo#tgWebAppVersion=9.0&tgWebAppPlatform=android');
  await expect(page.getByRole('heading', { name: 'Демо для жюри' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-telegram-ready', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-telegram-expanded', 'true');
  await page.getByRole('link', { name: 'Обзор', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Обзор' })).toBeVisible();
});

test('loads a factory, advances a live shift, injects a shared failure and exports its report', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Обзор' })).toBeVisible();
  const picker = page.getByRole('combobox', { name: 'Выбрать сценарий' });
  await picker.selectOption('normal:1');
  await expect(page.getByRole('button', { name: 'Загрузить фабрику' })).toBeEnabled();
  await page.getByRole('button', { name: 'Загрузить фабрику' }).click();
  await expect(page.getByRole('heading', { name: 'Карта производства' })).toBeVisible({ timeout: 15_000 });

  await page.getByRole('link', { name: 'Демо для жюри' }).click();
  await expect(page.getByRole('heading', { name: 'BASELINE FACTORY' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'PHOENIX FACTORY' })).toBeVisible();
  await page.getByRole('button', { name: 'Запустить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Пауза', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Пауза', exact: true }).click();
  await page.getByRole('button', { name: 'Следующее событие' }).click();

  await page.getByLabel('Устройство отказа').selectOption('MX-01');
  await page.getByRole('button', { name: 'Симулировать поломку' }).click();
  await expect(page.getByText('Отказ оборудования', { exact: true })).toHaveCount(2, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Восстановить', exact: true }).click();
  await expect(page.getByText('Оборудование восстановлено', { exact: true })).toHaveCount(2, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Сохранить отчёт' }).click();
  await expect(page.getByRole('heading', { name: 'Сохранённые отчёты' })).toBeVisible();
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'CSV', exact: true }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^report-.*\.csv$/);
  expect(errors).toEqual([]);
});

test('renders the computed teaching example and switches theme and language', async ({ page }) => {
  await page.goto('/#model');
  await expect(page.getByText('Loss 75', { exact: true })).toBeVisible();
  await page.getByLabel('Очередь на одной машине').selectOption('A,B,C');
  await expect(page.getByText('Loss 0', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Настройки' }).click();
  await page.getByLabel('Язык интерфейса').selectOption('en');
  await page.getByLabel('Theme').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('link', { name: 'Mathematical Model' }).click();
  await expect(page.getByRole('heading', { name: 'Weighted tardiness' })).toBeVisible();
});

test('shows deadline evidence and the recorded scaling table', async ({ page }) => {
  await page.goto('/#diagnostics');
  await expect(page.getByRole('heading', { name: 'Критические пути партий' })).toBeVisible({ timeout: 15_000 });
  const batch = page.getByRole('row').filter({ hasText: 'J-006' });
  await expect(batch).toContainText('Срок физически недостижим');
  await expect(page.getByRole('heading', { name: 'Ограничения мощности' })).toBeVisible();
  await expect(page.getByText('W-03', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Эксперименты' }).click();
  await page.getByRole('button', { name: 'Масштабирование' }).click();
  await expect(page.getByRole('heading', { name: 'Масштабирование · прогоны V0.4' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Пик МиБ' })).toBeVisible();
});

test('switches between the web presentation and jury demo without opening another tab', async ({ page, context }) => {
  await page.goto('/presentation');
  await expect(page).toHaveURL(/\/presentation\/#main-1$/);
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#position')).toHaveText('2 / 12');
  await page.locator('#jump').selectOption('5');
  await page.getByRole('button', { name: 'Показать учебную анимацию' }).click();
  await page.getByRole('button', { name: 'Оптимизировать очередь' }).click();
  await expect(page.locator('#loss')).toContainText('Loss 0');
  await page.keyboard.press('Escape');
  await page.locator('main').click();
  await page.keyboard.press('ArrowRight');
  await page.getByRole('link', { name: 'Перейти к живому демо' }).click();
  await expect(page.getByRole('heading', { name: 'Демо для жюри' })).toBeVisible();
  await page.getByRole('link', { name: 'Вернуться к презентации' }).click();
  await expect(page.locator('#position')).toHaveText('7 / 12');
  expect(context.pages()).toHaveLength(1);
});
