const { defineConfig, devices } = require('@playwright/test');
const { env } = require('./lib/env');

/**
 * GoCrown E2E. Прод, немецкий прокси.
 *
 *   npx playwright test                      # всё
 *   BASE_URL=https://dev.gocrown.com npx ...    # по дев-стенду
 *   PROXY=off npx ...                        # без прокси
 *   ALLOW_SIGNUP=true npx ...                # включить тесты, создающие игрока
 */
module.exports = defineConfig({
  testDir: './tests',
  // Прод за прокси отвечает медленно, SPA гидрируется ~10 с.
  timeout: 180000,
  expect: { timeout: 20000 },

  // На проде параллель не гоним: лишние сессии и регистрации с одного IP
  // легко читаются антифродом как подозрительная активность.
  fullyParallel: false,
  workers: 1,

  forbidOnly: !!process.env.CI,
  // Один повтор всегда: прод ходим через гео-прокси, он периодически
  // отдаёт ERR_TIMED_OUT. Повтор отделяет проблему сети от дефекта сайта.
  retries: process.env.CI ? 2 : 1,

  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'playwright-report/results.json' }],
  ],

  use: {
    baseURL: env.baseURL,
    httpCredentials: env.httpCredentials,
    ...(env.proxy ? { proxy: env.proxy } : {}),
    locale: env.geo.locale,
    timezoneId: env.geo.tz,
    actionTimeout: 30000,
    navigationTimeout: 60000,
    // Артефакты только по упавшим — иначе отчёт распухает.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  // Один профиль, десктопный. Мобильный убран намеренно: смоук отвечает на
  // вопрос «работает регистрация и вход или нет», а это один и тот же бэкенд
  // и та же форма — мобильный прогон отвечал бы на него второй раз и заводил
  // лишнего живого игрока на проде.
  // Вернуть при надобности: { name: 'mobile', use: { ...devices['Pixel 7'] } }
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
  ],
});
