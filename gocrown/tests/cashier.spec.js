/**
 * Касса: открывается ли и есть ли чем платить.
 *
 * Денег не двигаем и провайдера не дёргаем — только убеждаемся, что игрок
 * видит хотя бы один способ пополнения. Пустая касса не отличается от
 * рабочей ни по коду ответа, ни по виду лобби, но платить через неё нельзя.
 *
 * Игрока не создаёт — метка @core.
 */
const { test, expect } = require('@playwright/test');
const { Site } = require('../lib/po/site');
const { AuthModal } = require('../lib/po/auth-modal');
const { Cashier } = require('../lib/po/cashier');
const { manual } = require('../lib/manual');
const { env } = require('../lib/env');

test(
  '@core касса открывается и показывает способы оплаты',
  manual('войди существующим игроком, нажми Deposit — должна открыться касса со списком способов пополнения'),
  async ({ page }) => {
    test.skip(!env.account.email, 'Нужен существующий игрок: TEST_EMAIL в окружении');

    const site = new Site(page);
    await site.open();

    const form = await AuthModal.openLogIn(page);
    await form.fill(env.account.email, env.account.password);
    await form.clickSubmit();
    await site.waitAuthorized(45000);

    const cashier = await new Cashier(page).open();

    // Больше нуля, а не конкретное число: набор методов зависит от гео и
    // валюты игрока и меняется без нашего участия. Замерено 11.12.2026 —
    // на немецком гео их немного, так что порог здесь был бы ложным.
    const methods = await cashier.methodCount();
    expect(methods, 'касса открылась, но платить нечем').toBeGreaterThan(0);
  },
);
