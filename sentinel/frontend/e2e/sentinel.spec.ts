import { expect, test } from '@playwright/test'

test.beforeEach(async ({request}) => {
  const response = await request.post('/api/control', {data: {reset: true}})
  expect(response.ok()).toBe(true)
})

test('jury flow renders the factory, warns from telemetry, and services the mixer', async ({page, request}) => {
  const failures: string[] = []
  page.on('pageerror', error => failures.push(error.message))
  await page.goto('/presentation?slide=7')
  await expect(page.getByRole('heading', {name: 'Попробуйте обнаружить проблему до поломки'})).toBeVisible()
  await page.getByRole('link', {name: 'Почувствовать фабрику'}).click()
  await expect(page).toHaveURL(/\/demo$/)
  await expect(page.locator('.scene canvas')).toBeVisible()
  await page.getByRole('button', {name: 'MX-02', exact: true}).click()
  await expect(page.getByRole('heading', {name: 'Промышленный тестомес'})).toBeVisible()
  await request.post('/api/control', {data: {speed: 2}})
  await page.getByRole('button', {name: 'Симулировать деградацию'}).click()
  await expect(page.getByText('Сценарий запущен · MX-02')).toBeVisible()
  await expect(page.locator('.demo-alert')).toContainText('Износ подшипников', {timeout: 38_000})
  const status = await (await request.get('/api/status')).json()
  expect(status.units.find((unit: {id: string}) => unit.id === 'MX-02').alert_time).toBeGreaterThan(0)
  await page.getByRole('button', {name: 'На обслуживание'}).click()
  await expect(page.getByText('Обслуживание назначено')).toBeVisible()
  await expect.poll(async () => {
    const info = await (await request.get('/api/status')).json()
    return info.units.find((unit: {id: string}) => unit.id === 'MX-02').state
  }, {timeout: 20_000}).toBe('healthy')
  expect(failures).toEqual([])
  await page.getByRole('link', {name: 'К презентации'}).click()
  await expect(page).toHaveURL(/\/presentation\?slide=7$/)
})

test('offline routes expose measured experiments, editable network inputs, and replays', async ({page, baseURL, request}) => {
  const external: string[] = []
  await page.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith('http') && new URL(url).origin !== new URL(baseURL!).origin) {
      external.push(url)
      return route.abort()
    }
    return route.continue()
  })
  await page.goto('/network')
  const input = page.locator('.manual-grid input').first()
  await expect(input).toBeVisible()
  await input.fill('8')
  await page.getByRole('button', {name: 'Вычислить сеть'}).click()
  await expect(page.getByRole('heading', {name: 'Ручной forward pass'})).toBeVisible()
  await page.getByRole('button', {name: 'Начать forward pass'}).click()
  await expect(page.getByRole('button', {name: 'Следующий слой'})).toBeVisible()
  await page.goto('/experiments')
  await expect(page.getByRole('heading', {name: 'Метрики по эпизодам'})).toBeVisible()
  await page.goto('/comparison')
  await page.getByRole('button', {name: 'Запустить сравнение'}).click()
  await expect(page.getByRole('heading', {name: 'WITHOUT SENTINEL'})).toBeVisible({timeout: 20_000})
  await expect(page.getByRole('heading', {name: 'WITH SENTINEL', exact: true})).toBeVisible()
  await expect(page.locator('.scene canvas')).toHaveCount(2)
  const pair = await (await request.get('/api/comparison')).json()
  expect(pair[0].failures).toBe(1)
  expect(pair[1].failures).toBe(0)
  expect(external).toEqual([])
})

test('mobile navigation, telemetry pause and presentation keyboard work', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844})
  await page.goto('/equipment')
  await expect(page.getByRole('heading', {name: 'Оборудование', exact: true})).toBeVisible()
  await page.getByRole('button', {name: 'Открыть меню'}).click()
  await page.getByRole('link', {name: 'Телеметрия', exact: true}).click()
  await page.getByRole('button', {name: 'Пауза', exact: true}).click()
  await expect(page.getByText('Симуляция на паузе')).toBeVisible()
  await expect(page.getByRole('img', {name: 'Температура во времени'})).toBeVisible()
  await page.goto('/presentation?slide=4')
  await expect(page.getByRole('heading', {name: 'От сигнала к действию'})).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', {name: 'Веса проектируем математически'})).toBeVisible()
  await page.getByRole('button', {name: 'Заметки докладчика'}).click()
  await expect(page.locator('.speaker-notes')).toBeVisible()
})
