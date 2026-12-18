/**
 * Формы регистрации и входа GoCrown.
 *
 * Поведение зависит от страницы — это не баг тестов, а устройство сайта:
 *
 *  - /en/games/... (основной сайт) — обе кнопки шапки открывают модалки,
 *    дублей id на странице нет. Это рабочая страница для тестов авторизации.
 *  - /en/welcome/ (лендинг для гостя) — форма регистрации ВСТРОЕНА в страницу,
 *    `#btn_register_top` модалку не открывает, а прокручивает к ней.
 *    Кнопка входа модалку открывает. Когда модалка регистрации всё же
 *    открывается (через ссылку Sign Up), поля с теми же id на странице
 *    оказываются в двух экземплярах.
 *
 * Поэтому поля всегда ищем внутри найденного контейнера формы, а не по
 * голому id: иначе strict mode падает на двух совпадениях, а `.first()`
 * молча заполняет форму на фоне вместо модалки.
 */
const { expect } = require('@playwright/test');

/**
 * Текст, появившийся в `after` и отсутствовавший в `before`.
 * Режем по предложениям: сообщение валидации вклинивается между подписями формы.
 */
function diffText(before, after) {
  if (!after || after === before) return null;
  const was = new Set(before.split(/\s+/));
  const added = after.split(/\s+/).filter((w) => w && !was.has(w));
  return added.length ? added.join(' ') : null;
}

const SEL = {
  modal: '.base-modal',
  signUp: {
    mail: '#autotest-locator-modal-sign-up-mail',
    pass: '#autotest-locator-modal-sign-up-pass',
    submit: '#autotest-locator-modal-sign-up-btn',
    // Галка «I am 18 years old and I accept …». У элемента НЕ `id`, а `id-test`,
    // поэтому поиск по `#autotest-...` его не находит. Появляется в разметке
    // только после заполнения полей, до этого его в форме нет.
    consent: '[id-test="autotest-locator-modal-sign-up-check"]',
  },
  logIn: {
    mail: '#autotest-locator-modal-log-in-mail',
    pass: '#autotest-locator-modal-log-in-pass',
    submit: '#autotest-locator-modal-log-in-btn',
  },
  close: '#autotest-locator-create-account-modal-close-icon',
  header: { signUp: '#btn_register_top', logIn: '#btn_login_top' },
};

class AuthModal {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {'signUp'|'logIn'} kind
   */
  constructor(page, kind) {
    this.page = page;
    this.kind = kind;
    this.sel = SEL[kind];
    /** @type {'modal'|'inline'|null} где нашли форму */
    this.mode = null;
    /** @type {{email?: string, password?: string}} что уже вводили — для перенабора */
    this.typed = {};
    this.root = page.locator(SEL.modal).first();
    this.#bind();
  }

  #bind() {
    this.mail = this.root.locator(this.sel.mail);
    this.pass = this.root.locator(this.sel.pass);
    this.submit = this.root.locator(this.sel.submit);
    this.consent = this.sel.consent ? this.root.locator(this.sel.consent) : null;
    this.closeIcon = this.root.locator(SEL.close);
  }

  /**
   * Найти контейнер формы: сначала модалку, иначе встроенную форму страницы.
   * Контейнер обязательно содержит поле e-mail нужного вида — так мы не
   * цепляем чужую модалку (например, куки-баннер или промо-попап).
   */
  async attach(timeout = 25000) {
    const field = this.page.locator(this.sel.mail);
    const modal = this.page.locator(SEL.modal).filter({ has: field });
    const inline = this.page.locator('form').filter({ has: field });

    // `<form>` внутри модалки отрисовывается раньше самого `.base-modal`,
    // поэтому встроенную форму принимаем только после паузы: иначе модалку
    // на лобби ошибочно примем за встроенную форму лендинга.
    const started = Date.now();
    const graceForModal = 6000;
    const until = started + timeout;

    while (Date.now() < until) {
      if (await modal.count()) {
        this.root = modal.first();
        this.mode = 'modal';
        this.#bind();
        return this;
      }
      if ((await inline.count()) && Date.now() - started > graceForModal) {
        this.root = inline.first();
        this.mode = 'inline';
        this.#bind();
        return this;
      }
      await this.page.waitForTimeout(500);
    }
    throw new Error(
      `Форма «${this.kind}» не найдена за ${timeout} мс: ни модалки, ни встроенной формы ` +
        `с полем ${this.sel.mail}. Текущий URL: ${this.page.url()}`,
    );
  }

  /**
   * Открыть форму кнопкой в шапке — круг кликов, перезагрузка, ещё круг.
   *
   * Клики внутри круга повторяем из-за гидрации: кнопка отрисовывается раньше,
   * чем Next.js навешивает обработчик, и первый клик по готовой на вид шапке
   * нередко уходит в пустоту. Повтор надёжнее фиксированной паузы — не
   * угадываем время гидрации.
   *
   * Но если круг кончился впустую, дело уже не в ней: за эти секунды гидрация
   * давно прошла бы. Так выглядит недокачанный через прокси JS-чанк — шапка
   * нарисована, кнопка даже получает фокус, а обработчиков нет, и ждать
   * бесполезно. Лечит только перезагрузка с чистой загрузкой бандла.
   * Поймано на прогоне 24.11.2026: тест «неверный пароль» отвалился так один
   * раз из тридцати.
   */
  static async open(page, kind, rounds = 2, attempts = 3) {
    const sel = kind === 'signUp' ? SEL.header.signUp : SEL.header.logIn;
    let last;

    for (let r = 0; r < rounds; r++) {
      if (r > 0) {
        // Перезагрузка идёт через тот же капризный прокси и сама может не
        // доехать — тогда в браузере остаётся chrome-error://, где нет вообще
        // ничего, и тест падает с невнятным «нет кнопки в шапке».
        // Поэтому держим адрес и при неудаче заходим заново.
        const back = page.url();
        const reloaded = await page
          .reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
          .then(() => true)
          .catch((e) => {
            last = e;
            return false;
          });
        if (!reloaded || /^chrome-error/.test(page.url())) {
          await page.goto(back, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => {
            last = e;
          });
        }
        // Ленивый require: не тащим Site в зависимости модуля ради одного вызова.
        const { Site } = require('./site');
        await new Site(page).dismissOverlays().catch(() => {});
      }

      const btn = page.locator(sel);
      const ready = await expect(btn, `нет кнопки ${sel} в шапке`)
        .toBeVisible({ timeout: 30000 })
        .then(() => true)
        .catch((e) => {
          last = e;
          return false;
        });
      if (!ready) continue;

      for (let i = 0; i < attempts; i++) {
        await btn.click({ timeout: 15000 }).catch((e) => {
          last = e;
        });
        const m = new AuthModal(page, kind);
        try {
          await m.attach(8000);
          return await m.waitOpen();
        } catch (e) {
          last = e;
        }
      }
    }

    throw new Error(
      `Форма «${kind}» не открылась: ${rounds} круга(ов) по ${attempts} клика(ов) ` +
        `по ${sel} с перезагрузкой между кругами, страница ${page.url()}. ` +
        `Последняя ошибка: ${last && last.message}`,
    );
  }

  static openSignUp(page) {
    return AuthModal.open(page, 'signUp');
  }

  static openLogIn(page) {
    return AuthModal.open(page, 'logIn');
  }

  async waitOpen() {
    await expect(this.root, `форма «${this.kind}» не видна`).toBeVisible({ timeout: 25000 });
    await expect(this.mail, `нет поля e-mail в форме «${this.kind}»`).toBeVisible({ timeout: 20000 });
    // Снимок чистой формы. Сравнивать появившийся текст надо именно с ней:
    // форма валидируется на вводе, и к моменту отправки ошибка уже на экране.
    this.baseline = await this.text().catch(() => '');
    return this;
  }

  /** Заполнить поля. undefined — поле не трогаем. */
  async fill(email, password) {
    if (email !== undefined) {
      this.typed.email = email;
      await this.mail.fill(email);
    }
    if (password !== undefined) {
      this.typed.password = password;
      await this.pass.fill(password);
    }
    await this.selectState();
    await this.acceptTerms();
    // форма валидируется на вводе, кнопка разблокируется не мгновенно
    await this.page.waitForTimeout(800);
    return this;
  }

  /**
   * Выбрать регион (State), если форма его спрашивает.
   *
   * Появился на GoCrown 18.12.2026. До этого платформа требовала
   * `profile.state`, а поля в форме не было: Sign Up молча отдавал
   * 422 `profile.state blank`, и зарегистрироваться было нельзя.
   * У LilaBet поля нет — тогда метод ничего не делает.
   *
   * autotest-локатора у поля нет, поэтому ищем по подписи. Берём первый
   * вариант списка: он зависит от страны, а какой именно регион — тесту
   * всё равно.
   */
  async selectState() {
    const box = this.root.locator('div', { hasText: /^State$/ }).last();
    // Поле дорисовывается после страны, а не вместе с формой: мгновенная
    // проверка `count()` его не застаёт. У кого поля нет — ждём впустую
    // эти секунды один раз за регистрацию, это дешевле пропущенного поля.
    const appeared = await box
      .waitFor({ state: 'visible', timeout: 6000 })
      .then(() => true)
      .catch(() => false);
    if (!appeared) return this;
    await box.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    await box.click({ timeout: 5000 }).catch(() => {});
    await this.page.waitForTimeout(1200);
    const option = this.root.locator('li, [role="option"]').filter({ hasText: /\S/ }).first();
    if ((await option.count()) === 0) return this;
    await option.click({ timeout: 5000 }).catch(() => {});
    await this.page.waitForTimeout(600);
    return this;
  }

  /**
   * Отметить согласие 18+ / Privacy Policy / T&C, если форма его требует.
   *
   * Поведение брендов разное, проверено 14.12.2026 на проде:
   *  - GoCrown — галка снята, и без неё Sign Up остаётся disabled. Это верно.
   *  - LilaBet — галка приходит уже с `checked`, кнопка активна сразу.
   * Поэтому отмечаем только снятую: повторный клик по отмеченной снял бы её.
   *
   * Сам input скрыт (класс `peer`, видимую рамку рисует соседний `span`), и
   * лежит ниже сгиба модалки. Поэтому `check()` падает с «outside of the
   * viewport», а программный `click()` по label React не замечает. Рабочий
   * путь — прокрутить к label и кликнуть по нему как человек.
   */
  async acceptTerms() {
    if (!this.consent || (await this.consent.count()) === 0) return this;
    if (await this.consent.isChecked().catch(() => true)) return this;
    const label = this.consent.locator('xpath=ancestor::label[1]');
    if ((await label.count()) === 0) return this;
    await label.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    await label.click({ timeout: 5000 }).catch(() => {});
    await this.page.waitForTimeout(400);
    return this;
  }

  /** Перенабрать то, что уже вводили, — чтобы заново дёрнуть валидацию. */
  async retype() {
    for (const [field, value] of [[this.mail, this.typed.email], [this.pass, this.typed.password]]) {
      if (value === undefined) continue;
      await field.fill('').catch(() => {});
      await field.fill(value).catch(() => {});
    }
    await this.page.waitForTimeout(1200);
  }

  async clickSubmit() {
    // Кнопка разблокируется валидацией на вводе, и изредка та не срабатывает
    // с первого раза: поля заполнены, а кнопка остаётся disabled. Ожидание
    // тут не помогает — помогает перенабор. Поймано 10.12.2026 на LilaBet.
    const enabled = (ms) =>
      expect(this.submit).toBeEnabled({ timeout: ms }).then(() => true).catch(() => false);

    if (!(await enabled(12000))) await this.retype();
    await expect(this.submit, 'кнопка отправки неактивна').toBeEnabled({ timeout: 12000 });
    await this.submit.click();
    return this;
  }

  /** Весь текст формы — для разбора сообщений валидации. */
  async text() {
    return (await this.root.innerText()).replace(/\s+/g, ' ').trim();
  }

  /**
   * Отправить форму и вернуть текст, которого в ней не было до отправки.
   *
   * Сравниваем «до» и «после» вместо поиска знакомых слов: платформа отдаёт
   * ошибки на языке браузера, а не страницы — на английском `/en/` при
   * локали de-DE приходит «Ungültige E-Mail oder Passwort». Проверять по
   * словарю пришлось бы на каждый язык, а разница текста работает везде.
   *
   * @returns {Promise<string|null>} появившийся текст или null
   */
  async submitExpectingError(wait = 12000) {
    // Берём снимок пустой формы, снятый при открытии. Снимок «прямо сейчас»
    // не годится: ошибка валидации успевает появиться ещё при вводе, попадает
    // в «до», и разница выходит пустой — тест решает, что ошибки нет вовсе.
    // Ровно на этом падал «невалидный e-mail» на прогоне 24.11.2026.
    const before = this.baseline || (await this.text());
    await this.clickSubmit();

    const until = Date.now() + wait;
    while (Date.now() < until) {
      const after = await this.text().catch(() => before);
      const added = diffText(before, after);
      if (added) return added;
      await this.page.waitForTimeout(1000);
    }
    return null;
  }

  /** Видимое сообщение об ошибке, если есть. */
  async error() {
    const t = await this.text();
    const m = t.match(
      /(Invalid email format|Invalid e-?mail|already (exists|taken|registered)|(wrong|incorrect|invalid) (e-?mail|password|credentials)|not found|too short|at least \d+|must (be|contain)|is required|Password .*?(short|weak|match))[^.!]*/i,
    );
    return m ? m[0].trim() : null;
  }

  /**
   * Перейти из регистрации во вход и наоборот — ссылкой внутри формы.
   * Клик тоже повторяем: ссылка живёт внутри только что отрисованной модалки.
   */
  async switchTo(kind, attempts = 3) {
    const re = kind === 'logIn' ? /^log ?in$/i : /^sign ?up$/i;
    let last;
    for (let i = 0; i < attempts; i++) {
      await this.root
        .locator('button, a')
        .filter({ hasText: re })
        .last()
        .click({ timeout: 15000 })
        .catch((e) => {
          last = e;
        });
      const next = new AuthModal(this.page, kind);
      try {
        await next.attach(8000);
        return await next.waitOpen();
      } catch (e) {
        last = e;
      }
    }
    throw new Error(
      `Не удалось переключиться на «${kind}» за ${attempts} клика(ов). ${last && last.message}`,
    );
  }

  /**
   * Закрыть модалку. Крестик ищем на уровне страницы: он может лежать в
   * обёртке `.base-modal-wrapper`, то есть вне самого `.base-modal`.
   * Факт закрытия проверяем по исчезновению поля e-mail, а не контейнера:
   * контейнер переиспользуется под другие модалки.
   */
  async close() {
    if (this.mode !== 'modal') {
      throw new Error('Встроенную форму закрыть нельзя — она часть страницы');
    }
    const field = this.page.locator(this.sel.mail);
    const icon = this.page.locator(SEL.close);
    const byName = this.page.getByRole('button', { name: /close .*modal/i });

    /**
     * Крестик закрывается не с первого способа:
     *  - по центру кнопки лежит SVG `<use>` и перехватывает попадание,
     *    поэтому обычный клик «проходит», но модалку не закрывает — нужен force;
     *  - кнопок с именем «Close registration modal» на странице две, и обработчик
     *    висит не на той, что находится по id;
     *  - клик по подложке на этом фронте намеренно не закрывает форму.
     * Поэтому идём лесенкой до прямого DOM-клика, который не зависит от попадания.
     */
    for (const act of [
      async () => (await byName.count()) && byName.first().click({ timeout: 8000, force: true }),
      async () => (await icon.count()) && icon.first().click({ timeout: 8000, force: true }),
      async () => (await icon.count()) && icon.first().evaluate((e) => e.click()),
      async () => this.page.keyboard.press('Escape'),
      async () => this.page.locator('.base-modal-overlay').first().click({ timeout: 8000, force: true }),
    ]) {
      await act().catch(() => {});
      // Ждём именно с автоожиданием: у модалки есть анимация закрытия,
      // мгновенная проверка видимости ловит её ещё в DOM.
      const closed = await expect(field)
        .toBeHidden({ timeout: 8000 })
        .then(() => true)
        .catch(() => false);
      if (closed) return;
    }
    throw new Error('Модалка не закрылась ни крестиком, ни Escape, ни кликом по подложке');
  }
}

module.exports = { AuthModal, SEL };
