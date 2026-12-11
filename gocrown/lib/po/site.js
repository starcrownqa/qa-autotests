/**
 * Сайт GoCrown: открытие страниц, шапка, состояние авторизации.
 */
const { expect } = require('@playwright/test');
const { env } = require('../env');

/** Сколько ждём гидрацию SPA. Фронт на Next.js поднимается небыстро. */
const READY_TIMEOUT = 45000;

/**
 * Страница по умолчанию для проверок авторизации — лобби игр, а не `/en/`.
 * `/en/` для гостя редиректит на лендинг `/en/welcome/`, где форма регистрации
 * встроена в страницу и id полей задваиваются. В лобби обе кнопки шапки
 * открывают обычные модалки и дублей нет.
 */
const LOBBY = '/en/games/categories/all/';

class Site {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.loginBtn = page.locator('#btn_login_top');
    this.registerBtn = page.locator('#btn_register_top');
  }

  /**
   * Открыть страницу и дождаться, пока SPA отрисует шапку.
   * Гостя узнаём по кнопке входа, авторизованного — по кнопке Deposit.
   */
  async open(path = LOBBY, attempts = 3) {
    // Гео-прокси подтормаживает и иногда отдаёт ERR_TIMED_OUT на ровном месте.
    // Это инфраструктура, а не дефект сайта, поэтому переход повторяем.
    let last;
    for (let i = 0; i < attempts; i++) {
      try {
        await this.page.goto(env.url(path), { waitUntil: 'domcontentloaded', timeout: 60000 });
        last = null;
        break;
      } catch (e) {
        last = e;
        if (!/ERR_TIMED_OUT|ERR_CONNECTION|ERR_PROXY|ERR_EMPTY_RESPONSE|Timeout/i.test(e.message)) throw e;
        await this.page.waitForTimeout(3000);
      }
    }
    if (last) {
      throw new Error(
        `Не открылась ${env.url(path)} за ${attempts} попытки через прокси ${env.geo.proxy} ` +
          `(гео ${env.geoName}). Похоже на проблему с прокси: ${last.message.slice(0, 120)}`,
      );
    }
    await this.assertNotGeoBlocked();
    await this.dismissOverlays();
    await expect(
      this.loginBtn.or(this.page.getByRole('button', { name: /^deposit$/i }).first()),
      'шапка не отрисовалась: нет ни кнопки Log In, ни Deposit',
    ).toBeVisible({ timeout: READY_TIMEOUT });
    return this;
  }

  /**
   * Гео-блок — это не упавший тест, а неподходящий прокси.
   * Падаем сразу и с понятным текстом, чтобы не искать причину в селекторах.
   */
  async assertNotGeoBlocked() {
    const blocked = this.page.getByText(/cannot be accessed in your country/i).first();
    if (await blocked.isVisible({ timeout: 8000 }).catch(() => false)) {
      throw new Error(
        `Гео-блок: ${env.baseURL} не пускает с гео ${env.geoName} (${env.geo.proxy}). ` +
          'Проверь прокси в Platform/proxy.md или задай другой: PROXY_SERVER=ip:port.',
      );
    }
  }

  /** Куки-баннеры и прочие оверлеи, если появятся, — чтобы не перехватывали клики. */
  async dismissOverlays() {
    const accept = this.page
      .getByRole('button', { name: /^(accept|accept all|got it|ok|agree)$/i })
      .first();
    if (await accept.isVisible({ timeout: 2500 }).catch(() => false)) {
      await accept.click({ timeout: 5000 }).catch(() => {});
    }
  }

  /**
   * Данные игрока с платформы. Это и есть источник правды про авторизацию:
   * токена в localStorage нет, сессия живёт в куках (_casino_session).
   * @returns {Promise<{status:number, body:any}>}
   */
  async player() {
    const ask = async () =>
      this.page.evaluate(async () => {
        const r = await fetch('/bff/api/player/', { credentials: 'include' });
        let body = null;
        try {
          body = await r.json();
        } catch {
          body = null;
        }
        return { status: r.status, body };
      });

    // После успешного входа сайт уходит на другую страницу, и запрос может
    // попасть ровно в момент перехода: «Execution context was destroyed».
    // Это не отказ авторизации, а гонка с навигацией — спрашиваем ещё раз.
    for (let i = 0; i < 3; i++) {
      try {
        return await ask();
      } catch (e) {
        if (!/Execution context was destroyed|because of a navigation/i.test(e.message)) throw e;
        await this.page.waitForTimeout(1000);
      }
    }
    return { status: 0, body: null };
  }

  /** Авторизован ли игрок сейчас. */
  async isAuthorized() {
    const { status, body } = await this.player();
    return status === 200 && !!(body && body.email);
  }

  /** Ждём, пока платформа признает игрока авторизованным (после submit это не мгновенно). */
  async waitAuthorized(timeout = 30000) {
    const until = Date.now() + timeout;
    let last = null;
    while (Date.now() < until) {
      last = await this.player();
      if (last.status === 200 && last.body && last.body.email) return last.body;
      await this.page.waitForTimeout(1500);
    }
    throw new Error(
      `Игрок не авторизован за ${timeout} мс. Последний ответ /bff/api/player/: ` +
        `${last && last.status} ${JSON.stringify(last && last.body).slice(0, 200)}`,
    );
  }

  /** Проверить, что авторизации нет и она не появилась (негативные сценарии). */
  async assertStillGuest(settle = 6000) {
    await this.page.waitForTimeout(settle);
    const { status, body } = await this.player();
    if (status === 200 && body && body.email) {
      throw new Error(`Ожидали отказ, но игрок авторизовался: ${body.email}`);
    }
  }
}

module.exports = { Site, READY_TIMEOUT, LOBBY };
