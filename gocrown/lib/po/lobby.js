/**
 * Лобби и страница игры.
 *
 * Плитки игр ищем по ссылке на карточку игры, а не по классам вёрстки:
 * классы здесь генерируются дизайн-системой (`ds-*`) и меняются от релиза
 * к релизу, а адрес `/<язык>/game/<слаг>/` — часть публичного роутинга.
 * Категории живут по соседнему адресу `/games/categories/…`, поэтому их
 * из выборки исключаем явно.
 */
const { expect } = require('@playwright/test');
const { env } = require('../env');

class Lobby {
  constructor(page) {
    this.page = page;
    this.tiles = page.locator('a[href*="/game/"]:not([href*="/games/"])');
  }

  /** @param {string} [category] слаг категории: all, popular, new-games, live-casino… */
  async open(category = 'all') {
    await this.page.goto(env.url(`/en/games/categories/${category}/`), {
      waitUntil: 'domcontentloaded',
      timeout: 90000,
    });
    // Витрина дорисовывается после гидрации: в отданном сервером HTML игр нет.
    // Проверено 11.12.2026 — поиск по телу ответа не находил ни одного слага.
    await expect(this.tiles.first()).toBeVisible({ timeout: 45000 });
    return this;
  }

  async count() {
    return this.tiles.count();
  }

  /** Открывает первую плитку и возвращает её адрес. */
  async openFirst() {
    const href = await this.tiles.first().getAttribute('href');
    await this.page.goto(env.url(href), { waitUntil: 'domcontentloaded', timeout: 90000 });
    return href;
  }
}

module.exports = { Lobby };
