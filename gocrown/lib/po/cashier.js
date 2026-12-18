/**
 * Касса (модалка депозита).
 *
 * Здесь платформа разметила элементы своими `autotest-locator-*`, так что
 * цепляемся за них, а не за классы. Кнопку открытия кассы приходится искать
 * по тексту: у неё такого идентификатора нет (проверено 11.12.2026).
 */
const { expect } = require('@playwright/test');

class Cashier {
  constructor(page) {
    this.page = page;
    this.openButton = page.getByRole('button', { name: /^Deposit$/i }).first();
    this.modal = page.locator('#autotest-locator-deposit-modal-close-icon');
    this.methods = page.locator('#autotest-locator-deposit-container-payment-methods-all');
  }

  /** Открывает кассу из шапки. Требует уже выполненного входа. */
  async open() {
    await this.openButton.click();
    await expect(this.modal, 'касса не открылась').toBeVisible({ timeout: 30000 });
    return this;
  }

  /** Сколько способов оплаты показано. */
  async methodCount() {
    await expect(this.methods, 'в кассе нет блока со способами оплаты').toBeVisible({
      timeout: 30000,
    });

    // Сам блок появляется раньше, чем его содержимое: касса открылась,
    // а методы ещё едут. Проверено 11.12.2026 — счёт сразу после открытия
    // стабильно давал ноль, с паузой в десять секунд метод находился.
    // Поэтому ждём первый способ, а не доверяем видимости контейнера.
    const items = this.methods.locator('button, [role="button"], a');
    await expect(items.first(), 'касса открылась, но платить нечем').toBeVisible({
      timeout: 30000,
    });
    return items.count();
  }
}

module.exports = { Cashier };
