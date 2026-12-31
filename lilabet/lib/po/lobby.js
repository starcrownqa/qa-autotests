/**
 * Лобби и запуск игры из него.
 *
 * Плитка игры — элемент списка в <main> с картинкой игры (alt = название).
 * Остальное в плитке зависит от бренда и от того, вошёл ли игрок: у гостя
 * в ней кнопка `play slot button`, а у вошедшего на LilaBet кнопка — это
 * «избранное» без подписи, и Play появляется ссылкой только при наведении.
 * Проверено 30.12.2026 на обоих брендах.
 *
 * Ссылки на `/<язык>/game/<слаг>/` на странице лобби есть, но это лента
 * выигрышей (`aria-label="winner game card"`), а не витрина. Раньше тест
 * считал именно их и падал, когда ленты не было: 24.12 и 29.12 ночью витрина
 * была полной (18 плиток на скриншоте), а тест решил, что лобби пустое.
 * Поэтому на ссылки не опираемся.
 */
const { expect } = require('@playwright/test');
const { env } = require('../env');

class Lobby {
  constructor(page) {
    this.page = page;
    // Только видимые: у вошедшего игрока первым в DOM бывает скрытый элемент,
    // и тогда «первая плитка» оказывается невидимой.
    this.tiles = page
      .locator('main ul > li')
      .filter({ has: page.locator('img[alt]') })
      .filter({ hasNot: page.locator('[aria-label="winner game card"]') })
      .filter({ visible: true });
  }

  /** @param {string} [category] слаг категории: all, popular, new-games, live-casino… */
  async open(category = 'all') {
    await this.page.goto(env.url(`/en/games/categories/${category}/`), {
      waitUntil: 'domcontentloaded',
      timeout: 90000,
    });
    // Витрина дорисовывается после гидрации: в отданном сервером HTML игр нет.
    await expect(this.tiles.first()).toBeVisible({ timeout: 45000 });
    return this;
  }

  async count() {
    return this.tiles.count();
  }

  /**
   * Открывает первую игру витрины и возвращает её название.
   *
   * Наводим мышь на центр плитки, ждём появления Play и кликаем туда же.
   * locator.click() по кнопке сайт не принимает: страница игры не
   * открывается. Проверено 30.12.2026 на обоих брендах.
   *
   * Попытку повторяем: у вошедшего игрока на GoCrown витрина
   * перерисовывается уже после появления, и плитка, которую тест только что
   * нашёл, пропадает из DOM. Поэтому всё, что трогает плитку, — внутри
   * повтора: 31.12.2026 прокрутка стояла до него, и прогон в CI упал
   * на ней с «Element is not attached to the DOM».
   */
  async openFirst() {
    const tile = this.tiles.first();
    let name = 'первая игра';
    await expect(async () => {
      // Прошлый клик мог сработать с опозданием — второй уже не нужен.
      if (new URL(this.page.url()).pathname.includes('/game/')) return;
      name = (await tile.locator('img[alt]').first().getAttribute('alt', { timeout: 5000 })) || name;
      await tile.scrollIntoViewIfNeeded({ timeout: 5000 });
      const box = await tile.boundingBox({ timeout: 5000 });
      if (!box) throw new Error('плитка игры пропала со страницы');
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await this.page.mouse.move(x, y);
      await this.page.waitForTimeout(500);
      await this.page.mouse.click(x, y);
      await expect(this.page, `клик по игре «${name}» не открыл страницу игры`).toHaveURL(/\/game\//, {
        timeout: 15000,
      });
    }).toPass({ timeout: 60000 });
    return name;
  }

  /**
   * Сколько на странице фреймов, похожих на сам слот.
   *
   * Любой iframe не годится: чат, печать лицензии и пустой about:blank висят
   * на каждой странице, даже на лобби. Слот — это фрейм с настоящим адресом
   * и заметного размера: замерено 30.12.2026 — 1292×646 у игры Belatra,
   * а служебные фреймы 1×1 и 96×96.
   */
  async providerFrames() {
    return this.page.evaluate(() =>
      [...document.querySelectorAll('iframe')].filter((f) => {
        const r = f.getBoundingClientRect();
        return /^https?:/.test(f.getAttribute('src') || '') && r.width >= 300 && r.height >= 200;
      }).length,
    );
  }
}

module.exports = { Lobby };
