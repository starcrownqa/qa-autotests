/**
 * Витрина: есть ли во что играть и запускается ли игра.
 *
 * Зачем отдельно от смоука: HTTP-мониторинг этого не видит в принципе.
 * Он проверяет, что лобби отвечает, — и пустая витрина для него зелёная.
 * Проверено 11.12.2026: игр нет ни в HTML ответа, ни в клиентских запросах,
 * они дорисовываются после гидрации. Без браузера сюда не добраться.
 *
 * Игроков не создаёт, поэтому гоняется часто — метка @core, не @smoke.
 */
const { test, expect } = require('@playwright/test');
const { Lobby } = require('../lib/po/lobby');
const { Site } = require('../lib/po/site');
const { AuthModal } = require('../lib/po/auth-modal');
const { manual } = require('../lib/manual');
const { env } = require('../lib/env');

test.describe('Витрина', () => {
  test(
    '@core в лобби есть игры',
    manual('открой лобби — плитки игр должны прогрузиться, а не остаться пустым местом'),
    async ({ page }) => {
      const lobby = await new Lobby(page).open();

      // Порог, а не «больше нуля»: одна уцелевшая плитка — это тоже поломка
      // витрины, просто не такая заметная.
      //
      // Десять, а не «сколько видим»: витрина отдаёт первую порцию, остальное
      // по кнопке Load More. Замерено 30.12.2026 — 18 плиток на обоих брендах.
      const count = await lobby.count();
      expect(count, `в лобби ${count} игр — витрина почти пуста`).toBeGreaterThan(10);
    },
  );

  test(
    '@core игра запускается',
    manual('войди существующим игроком, открой лобби, наведи на любую игру и нажми Play — должна открыться страница игры и загрузиться сам слот'),
    async ({ page }) => {
      // Гостю Play на плитке открывает окно регистрации, а не игру
      // (проверено 30.12.2026). Запуск из лобби есть только у вошедшего.
      test.skip(!env.account.email, 'Нужен существующий игрок: TEST_EMAIL в окружении');

      const site = new Site(page);
      await site.open();
      const form = await AuthModal.openLogIn(page);
      await form.fill(env.account.email, env.account.password);
      await form.clickSubmit();
      await site.waitAuthorized(45000);

      const lobby = await new Lobby(page).open();
      // Сам проверяет, что открылась страница игры, и повторяет клик, если нет.
      const name = await lobby.openFirst();

      // Сам слот живёт во фрейме провайдера. Без него страница игры —
      // просто рамка вокруг пустоты.
      await expect
        .poll(() => lobby.providerFrames(), {
          message: `игра «${name}» не загрузилась — на странице нет фрейма провайдера`,
          timeout: 45000,
        })
        .toBeGreaterThan(0);
    },
  );
});
