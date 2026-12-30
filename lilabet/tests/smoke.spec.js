/**
 * Смоук: открыли форму → ввели данные → отправили → убедились, что получилось
 * → форма закрылась. Больше ничего. Проверки валидации, переключений между
 * формами и прочего тут нет намеренно: смоук отвечает на один вопрос —
 * работает регистрация и вход или нет.
 *
 * Регистрация заводит НАСТОЯЩЕГО игрока на проде при каждом прогоне.
 * Иначе её не проверить: без созданного игрока это не регистрация, а разглядывание формы.
 * Логин берётся из gen_account.py, он же пишет аккаунт в accounts.md.
 */
const { test, expect } = require('@playwright/test');
const { Site } = require('../lib/po/site');
const { AuthModal } = require('../lib/po/auth-modal');
const { newAccount } = require('../lib/account');
const { manual } = require('../lib/manual');
const { env } = require('../lib/env');

test.describe('Смоук', () => {
  test(
    '@smoke регистрация',
    manual('открой лобби, нажми Sign Up, возьми свежий логин из gen_account.py со стандартным тестовым паролем и зарегистрируйся — игрок должен создаться, форма закрыться'),
    async ({ page }) => {
      const site = new Site(page);
      await site.open();

      const { email, password } = newAccount();
      const form = await AuthModal.openSignUp(page);
      await form.fill(email, password);

      // Ответ на саму регистрацию. Форма отказ не показывает — просто
      // остаётся на экране, и без этого тест упал бы невнятным «игрок не
      // авторизован». Так было 30.12.2026, когда закрыли регистрацию из DE:
      // сервер отвечал 403 `registration_restricted_in_country`.
      const signup = page
        .waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/bff/api/users'), {
          timeout: 45000,
        })
        .catch(() => null);
      await form.clickSubmit();
      const res = await signup;
      if (res && res.status() >= 400) {
        const body = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`Сервер отклонил регистрацию (гео ${env.geoName}): ${res.status()} ${body}`);
      }

      // Факт регистрации берём с бэкенда, а не с картинки: на этих брендах
      // токена в localStorage нет, источник правды — GET /bff/api/player/.
      const player = await site.waitAuthorized(45000);
      expect(player.email, 'платформа вернула не того игрока').toBe(email);

      // Ждём исчезновения самой формы, а не «любой модалки»: после регистрации
      // платформа показывает баннер «Verify email …», и он тоже `.base-modal`.
      // Проверено 10.12.2026 — счёт по `.base-modal` давал ложное падение.
      await expect(
        page.locator('#autotest-locator-modal-sign-up-btn'),
        'после регистрации форма осталась на экране',
      ).toHaveCount(0, { timeout: 20000 });

      console.log(`зарегистрирован игрок id=${player.id} ${email} (гео ${env.geoName})`);
    },
  );

  test(
    '@smoke вход',
    manual('открой лобби, нажми Log In, возьми логин из accounts.md со стандартным тестовым паролем — должен произойти вход, форма закрыться, в шапке появиться Deposit'),
    async ({ page }) => {
      test.skip(!env.account.email, 'Нужен существующий игрок: TEST_EMAIL в окружении');

      const site = new Site(page);
      await site.open();

      const form = await AuthModal.openLogIn(page);
      await form.fill(env.account.email, env.account.password);
      await form.clickSubmit();

      const player = await site.waitAuthorized(45000);
      expect(player.email, 'вошли не под тем игроком').toBe(env.account.email);

      await expect(
        page.locator('#autotest-locator-modal-log-in-btn'),
        'после входа форма осталась на экране',
      ).toHaveCount(0, { timeout: 20000 });
    },
  );
});
