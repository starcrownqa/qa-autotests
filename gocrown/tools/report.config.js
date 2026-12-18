/**
 * Что писать в Slack про упавший прогон.
 *
 * Ключ — путь спеки от корня проекта. Если спеки нет в списке, берётся default.
 */
module.exports = {
  brand: 'gocrown',
  site: 'https://gocrown.com',

  /**
   * Кого тегаем. Slack ID вида U01ABCDEF тегнёт человека и пришлёт ему
   * уведомление; обычный текст останется просто подписью и никого не дёрнет.
   * ID смотрится в профиле: ⋮ → Copy member ID.
   */
  owners: {
    default: '',
    'tests/login.spec.js': '',
    'tests/registration.spec.js': '',
  },

  /** Раздел сайта — вторым полем в заголовке сообщения. */
  areas: {
    default: 'E2E',
    'tests/login.spec.js': 'Авторизация',
    'tests/registration.spec.js': 'Регистрация',
    'tests/lobby.spec.js': 'Витрина',
    'tests/cashier.spec.js': 'Касса',
    'tests/auth.spec.js': 'Авторизация',
  },

  /**
   * Что делать руками, если у теста нет своей подсказки.
   * У тестов подсказки заданы аннотацией manual прямо в спеке — они главнее.
   */
  hints: {
    default: 'открой сайт и проверь сценарий руками',
    'tests/login.spec.js': 'открой лобби, нажми Log In и проверь вход руками',
    'tests/registration.spec.js': 'открой лобби, нажми Sign Up и проверь форму руками',
  },

  /** Сколько упавших тестов перечислять в одном сообщении. */
  maxFailures: 8,
  /** До скольких символов режем текст ошибки. */
  maxErrorChars: 220,
};
