/**
 * Окружение GoCrown: базовый URL, basic-auth стенда, прокси.
 *
 * Всё переопределяется переменными окружения — на сервере секреты задаются
 * там, а не в файле. Значения по умолчанию совпадают с Platform/proxy.md.
 */

// Подхватываем .env рядом с проектом, если он есть. Без внешних зависимостей:
// на сервере переменные обычно приходят из окружения, .env — удобство для локалки.
(() => {
  const fs = require('fs');
  const path = require('path');
  const file = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    const key = m[1];
    const val = m[2].replace(/^["']|["']$/g, '');
    if (process.env[key] === undefined) process.env[key] = val;
  }
})();

/**
 * Секреты только из окружения. Раньше здесь лежали значения по умолчанию;
 * с переездом в репозиторий их убрали — пароли в git не кладём.
 * Локально значения берутся из `.env` рядом с проектом (см. .env.example),
 * в CI — из GitHub Secrets.
 */
function need(name, hint) {
  const v = process.env[name];
  if (v) return v;
  throw new Error(
    `Не задана переменная ${name}${hint ? ` (${hint})` : ''}. ` +
      'Локально: скопируй .env.example в .env и заполни. В CI: GitHub Secrets.',
  );
}

/**
 * Гео прогона. По умолчанию Германия, другое — GEO=CA вместе с прокси этой
 * страны в PROXY_SERVER=ip:port. Гео и прокси меняются только парой:
 * по гео выбираются локаль браузера и страна логина в gen_account.py.
 *
 * С 30.12.2026 регистрация из Германии закрыта намеренно, по просьбе
 * SoftSwiss: POST /bff/api/users/ отвечает 403
 * `registration_restricted_in_country`, вход при этом работает.
 * Поэтому смоук с регистрацией идёт из Канады, а проверки витрины — из DE.
 *
 * Прод пускает ещё GB (проверено 23.11.2026), AU отдаёт гео-блок,
 * NL-прокси из Platform/proxy.md не отвечает.
 */
const GEOS = {
  DE: { locale: 'de-DE', tz: 'Europe/Berlin', country: 'DE' },
  CA: { locale: 'en-CA', tz: 'America/Toronto', country: 'CA' },
};
const geoKey = String(process.env.GEO || 'DE').toUpperCase();
const geo = GEOS[geoKey];
if (!geo) {
  throw new Error(`Неизвестное гео GEO=${geoKey}. Есть: ${Object.keys(GEOS).join(', ')}.`);
}

/**
 * Прокси можно отключить (PROXY=off) — например, если тесты уже крутятся
 * на сервере внутри разрешённого гео и туннель не нужен.
 */
const proxyOff = String(process.env.PROXY || '').toLowerCase() === 'off';

const env = {
  geoName: geo.country,
  geo,

  /** Прод. Для дев-стенда: BASE_URL=https://dev.gocrown.com */
  baseURL: process.env.BASE_URL || 'https://gocrown.com',

  /** Basic-auth стенда. Единый для всех стендов бренда. */
  httpCredentials: {
    username: need('STAND_USER', 'логин basic-auth стенда'),
    password: need('STAND_PASS', 'пароль basic-auth стенда'),
  },

  /** Прокси. null — ходим напрямую. */
  proxy: proxyOff
    ? null
    : {
        server: `http://${need('PROXY_SERVER', 'адрес прокси, ip:port')}`,
        username: need('PROXY_USER', 'логин прокси'),
        password: need('PROXY_PASS', 'пароль прокси'),
      },

  /** Пароль тестовых аккаунтов — один на всех, он же в gen_account.py. */
  password: need('TEST_PASSWORD', 'пароль тестовых учёток'),

  /** Метка задачи в логине генерируемых аккаунтов. */
  tag: process.env.ACCOUNT_TAG || 'e2e',

  /**
   * Разрешить тесты, создающие реального игрока на проде.
   * По умолчанию выключено: такие тесты помечены @createsPlayer и пропускаются.
   */
  allowSignup: String(process.env.ALLOW_SIGNUP || '').toLowerCase() === 'true',

  /**
   * Существующий игрок для позитивных проверок входа.
   * Регистрацию на проде гоняем редко, а вход — постоянно, поэтому логин
   * держим в окружении, а не создаём игрока на каждый прогон.
   */
  account: {
    email: process.env.TEST_EMAIL || '',
    password: process.env.ACCOUNT_PASSWORD || need('TEST_PASSWORD', 'пароль тестовых учёток'),
  },
};

/** Абсолютный URL от базового. */
env.url = (p = '/') => new URL(p, env.baseURL).toString();

module.exports = { env };
