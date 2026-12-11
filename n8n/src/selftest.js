/**
 * Самопроверка логики доступности.
 *   PROXY_URL=http://user:pass@ip:port STAND_USER=.. STAND_PASS=.. node n8n/src/selftest.js
 * Секреты только из окружения — в файл не пишем.
 */
const { execFileSync } = require('child_process');
const { buildChecks, evaluate, decide, THRESHOLD } = require('./logic');

const PROXY = process.env.PROXY_URL || '';
const USER = process.env.STAND_USER || '';
const PASS = process.env.STAND_PASS || '';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

function fetchOne({ url, headers = {}, proxy = true, basic = true }) {
  const args = ['-sS', '-o', '/dev/stdout', '-w', '\\n@@@%{http_code}@@@', '-D', '/dev/stderr', '--max-time', '25', '-A', UA];
  if (proxy && PROXY) args.push('--proxy', PROXY);
  if (basic && USER) args.push('-u', `${USER}:${PASS}`);
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
  args.push(url);
  try {
    const res = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    const m = res.match(/\n@@@(\d+)@@@$/);
    const body = m ? res.slice(0, m.index) : res;
    // Заголовки curl положил в stderr, но execFileSync их нам не отдал — добираем вторым дешёвым запросом.
    const ctArgs = ['-sS', '-o', '/dev/null', '-w', '%{content_type}', '--max-time', '25', '-A', UA];
    if (proxy && PROXY) ctArgs.push('--proxy', PROXY);
    if (basic && USER) ctArgs.push('-u', `${USER}:${PASS}`);
    for (const [k, v] of Object.entries(headers)) ctArgs.push('-H', `${k}: ${v}`);
    ctArgs.push(url);
    const ct = execFileSync('curl', ctArgs, { encoding: 'utf8' });
    return { statusCode: m ? Number(m[1]) : 0, headers: { 'content-type': ct }, body };
  } catch (e) {
    return { error: { message: e.message } };
  }
}

let bad = 0;
const say = (ok, text) => { if (!ok) bad++; console.log(`  ${ok ? '✓' : '✗'} ${text}`); };

console.log('1. Живой прод — все проверки должны быть зелёными\n');
const checks = buildChecks();
const results = checks.map((c) => fetchOne({ url: c.url, headers: c.headers }));
checks.forEach((c, i) => {
  const v = evaluate(c, results[i]);
  say(v.ok, `${c.brand} · ${c.label} — ${v.ok ? `HTTP ${results[i].statusCode}, маркеры на месте` : v.reason}`);
});

console.log('\n2. Контрольные запросы\n');
const direct = fetchOne({ url: 'http://www.gstatic.com/generate_204', proxy: false, basic: false });
const viaProxy = fetchOne({ url: 'http://www.gstatic.com/generate_204', proxy: true, basic: false });
say(direct.statusCode === 204, `напрямую — HTTP ${direct.statusCode}`);
say(viaProxy.statusCode === 204, `через прокси — HTTP ${viaProxy.statusCode}`);

console.log('\n3. Сценарий: падение, выдержка, восстановление\n');
const state = {};
const t0 = Date.parse('2026-11-25T10:00:00Z');
const dead = { error: { message: 'connect ETIMEDOUT' } };
const brokenResults = checks.map((c, i) => (c.target === 'lilabet' ? dead : results[i]));

let r = decide({ checks, results, direct, viaProxy, state, now: t0 });
say(r.messages.length === 0, `всё зелено — сообщений ${r.messages.length} (ждали 0)`);

r = decide({ checks, results: brokenResults, direct, viaProxy, state, now: t0 + 300000 });
say(r.messages.length === 0, `первое падение — молчим, дребезг (сообщений ${r.messages.length})`);

r = decide({ checks, results: brokenResults, direct, viaProxy, state, now: t0 + 600000 });
say(r.messages.length === 1 && /не отвечает/.test(r.messages[0]), `второе подряд — алерт (порог ${THRESHOLD})`);
say(/LilaBet/.test(r.messages[0] || '') && !/GoCrown/.test(r.messages[0] || ''), 'алерт только про упавший бренд');

r = decide({ checks, results: brokenResults, direct, viaProxy, state, now: t0 + 900000 });
say(r.messages.length === 0, 'третье подряд — не повторяемся');

r = decide({ checks, results, direct, viaProxy, state, now: t0 + 1200000 });
say(r.messages.length === 1 && /снова в норме/.test(r.messages[0]), 'восстановление — отдельное сообщение');
say(/Было не в порядке 15 мин/.test(r.messages[0] || ''), `длительность посчитана: ${(r.messages[0] || '').split('\n')[1]}`);

console.log('\n4. Сценарий: упал прокси — бренды не обвиняем\n');
const s2 = {};
const deadProxy = { error: { message: 'connect ECONNREFUSED' } };
decide({ checks, results, direct, viaProxy, state: s2, now: t0 });
let r2 = decide({ checks, results: brokenResults, direct, viaProxy: deadProxy, state: s2, now: t0 + 300000 });
say(r2.messages.length === 0, 'первый провал прокси — молчим');
r2 = decide({ checks, results: brokenResults, direct, viaProxy: deadProxy, state: s2, now: t0 + 600000 });
say(r2.messages.length === 1 && /прокси не отвечает/i.test(r2.messages[0]), 'алерт про прокси, а не про бренды');
say(!/LilaBet не отвечает/.test(r2.messages.join('\n')), 'про LilaBet при мёртвом прокси не пишем');
say(s2.lilabet === undefined || s2.lilabet.fails === 0, 'счётчик бренда заморожен, а не накручен');

console.log('\n5. Сценарий: 200, но не тот ответ (HTML вместо API)\n');
const bffCheck = checks.find((c) => c.key === 'gocrown.bff');
const htmlInstead = { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<!DOCTYPE html><html>…' };
say(!evaluate(bffCheck, htmlInstead).ok, `HTML на месте API отбит: ${evaluate(bffCheck, htmlInstead).reason}`);
const geoBlocked = { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '_next Lila cannot be accessed in your country' };
say(!evaluate(checks[0], geoBlocked).ok, `гео-блок отбит: ${evaluate(checks[0], geoBlocked).reason}`);

console.log('\n6. Сценарий: форма ответа ноды n8n (тело в `data`, а не в `body`)\n');
// Именно на этом упал первый боевой прогон 11.12.2026.
const asN8n = (res) => ({ statusCode: res.statusCode, headers: res.headers, data: res.body });
checks.forEach((c, i) => {
  if (!results[i] || results[i].error) return;
  const v = evaluate(c, asN8n(results[i]));
  say(v.ok, `${c.brand} · ${c.label}: тело из «data» разобрано — ${v.ok ? 'ок' : v.reason}`);
});
say(
  !evaluate(bffCheck, { statusCode: 200, headers: { 'content-type': 'application/vnd.s.v1+json' }, data: null }).ok,
  'пустое тело не роняет ноду, а считается провалом',
);

console.log(`\n${bad ? `ПРОВАЛЕНО ПРОВЕРОК: ${bad}` : 'Все проверки пройдены.'}`);
process.exit(bad ? 1 : 0);
