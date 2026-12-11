/**
 * Подсказка «что проверить руками». Едет в Slack вместе с упавшим тестом,
 * поэтому пишем её так, чтобы человек без контекста повторил шаги и понял,
 * сломан сайт или сломался тест.
 *
 *   test('вход с верными данными', manual('открой лобби, нажми Log In…'), async ({ page }) => {
 */
const manual = (description) => ({ annotation: { type: 'manual', description } });

module.exports = { manual };
