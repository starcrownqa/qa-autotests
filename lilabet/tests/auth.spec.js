/**
 * Негативный вход: чужие данные не должны пускать.
 *
 * Проверка стоит дёшево, а ловит обе крайности разом — и когда форма
 * пускает кого попало, и когда перестаёт пускать вообще.
 *
 * Берём ЗАВЕДОМО НЕСУЩЕСТВУЮЩИЙ адрес, а не живого игрока с неверным
 * паролем. Проверено 11.12.2026: после нескольких неудачных попыток
 * платформа перестаёт пускать и с верным паролем — и негативный тест
 * начинает ронять позитивные, причём не сразу, а спустя прогон.
 * Адрес берём из gen_account.py с --no-log: журнал им не засоряем.
 *
 * Игрока не создаёт — метка @core.
 */
const { test, expect } = require('@playwright/test');
const { Site } = require('../lib/po/site');
const { AuthModal } = require('../lib/po/auth-modal');
const { unknownEmail } = require('../lib/account');
const { manual } = require('../lib/manual');
const { env } = require('../lib/env');

test(
  '@core несуществующий игрок не входит',
  manual('открой Log In, введи адрес, которого нет в системе, с любым паролем — вход не должен произойти'),
  async ({ page }) => {
    const site = new Site(page);
    await site.open();

    const form = await AuthModal.openLogIn(page);
    await form.fill(unknownEmail(), env.password);
    await form.clickSubmit();

    // Факт «не пустило» берём с бэкенда, как и в позитивном тесте: экран
    // может показать что угодно, источником правды остаётся player.
    await site.assertStillGuest();

    // Форма должна остаться на экране: закрылась — значит платформа решила,
    // что вход удался, и это поломка, даже если сессии нет.
    await expect(
      page.locator('#autotest-locator-modal-log-in-btn'),
      'форма входа закрылась, хотя игрока не существует',
    ).toBeVisible();
  },
);
