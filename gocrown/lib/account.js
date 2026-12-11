/**
 * Выдача тестовых логинов.
 *
 * Логины берём только из Platform/gen_account.py — таково правило проекта,
 * руками адреса не придумываем. Скрипт сам пишет выданный аккаунт в accounts.md,
 * поэтому по логину потом видно, под какую задачу он заведён.
 */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { env } = require('./env');

/**
 * Где искать генератор логинов.
 *   1. GEN_ACCOUNT — если путь задан руками;
 *   2. Platform/gen_account.py — рабочая машина: он же ведёт журнал accounts.md;
 *   3. tools/gen_account.py в этом репозитории — CI, где Platform/ нет.
 * Третий вариант умеет только выдать логин: журнала на раннере нет.
 */
const CANDIDATES = [
  process.env.GEN_ACCOUNT,
  path.resolve(__dirname, '..', '..', '..', 'Platform', 'gen_account.py'),
  path.resolve(__dirname, '..', '..', 'tools', 'gen_account.py'),
].filter(Boolean);

const GEN = CANDIDATES.find((p) => fs.existsSync(p)) || CANDIDATES[CANDIDATES.length - 1];

/**
 * @param {object} [opts]
 * @param {boolean} [opts.log=true] писать ли аккаунт в accounts.md.
 *   false — для адресов, которые заведомо не будут зарегистрированы
 *   (негативные проверки входа), чтобы не засорять журнал.
 * @returns {{email: string, password: string}}
 */
function newAccount({ log = true } = {}) {
  if (!fs.existsSync(GEN)) {
    throw new Error(
      `Не найден gen_account.py. Искал: ${CANDIDATES.join(', ')}.\n` +
        'Укажи путь через GEN_ACCOUNT=/путь/к/gen_account.py — логины берём только оттуда.',
    );
  }

  const args = [GEN, env.geo.country, '--brand', 'gocrown', '--tag', env.tag];
  if (!log) args.push('--no-log');

  let out;
  try {
    out = execFileSync('python3', args, { encoding: 'utf-8', timeout: 30000 });
  } catch (e) {
    throw new Error(`gen_account.py упал: ${e.message}`);
  }

  const email = (out.match(/Логин:\s*(\S+@\S+)/) || [])[1];
  if (!email) throw new Error(`Не смог разобрать логин из вывода gen_account.py:\n${out}`);

  return { email, password: env.password };
}

/** Адрес, которого заведомо нет в системе, — для негативных проверок входа. */
function unknownEmail() {
  return newAccount({ log: false }).email;
}

module.exports = { newAccount, unknownEmail, GEN };
