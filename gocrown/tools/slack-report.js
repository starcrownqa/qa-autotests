#!/usr/bin/env node
/**
 * Превращает JSON-отчёт Playwright в готовые сообщения для Slack.
 *
 *   npx playwright test > /dev/null 2>&1   # отчёт ляжет в playwright-report/results.json
 *   node tools/slack-report.js             # печатает JSON в stdout
 *
 * Сам никуда ничего не отправляет: печатает в stdout и на этом всё.
 * Отправкой занимается n8n — так скрипт можно гонять локально и видеть,
 * что именно уедет в канал, не трогая Slack.
 *
 * Формат stdout:
 *   { failed, flaky, passed, skipped, total, duration, messages: [текст, ...] }
 *
 * messages пуст, когда падений нет — n8n по этому и решает, слать или молчать.
 */
const fs = require('fs');
const path = require('path');
const cfg = require('./report.config');

const REPORT =
  process.env.PW_JSON_REPORT || path.resolve(__dirname, '..', 'playwright-report', 'results.json');

/** Убираем цвета из текста ошибки: в Slack это мусор вида [2m[22m. */
const stripAnsi = (s) => String(s || '').replace(/\u001b\[\d+m/g, '');

/** 142000 → «2m 22s» */
function human(ms) {
  const sec = Math.round(ms / 1000);
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

/** Первая осмысленная строка ошибки — в Slack многострочный стек не нужен. */
function shortError(message) {
  const text = stripAnsi(message).trim();
  const first = text.split('\n').find((l) => l.trim()) || 'без текста ошибки';
  return first.length > cfg.maxErrorChars
    ? `${first.slice(0, cfg.maxErrorChars - 1)}…`
    : first;
}

/**
 * Конфиг для спеки с откатом на default.
 * Сверяем по концу пути: в конфиге ключ «tests/login.spec.js», а Playwright
 * в отчёте отдаёт «login.spec.js» — точное совпадение тут не сработает.
 */
function pick(table, file) {
  if (table[file]) return table[file];
  const hit = Object.keys(table).find(
    (k) => k !== 'default' && (file.endsWith(k) || k.endsWith(file)),
  );
  return (hit && table[hit]) || table.default || '';
}

/** Slack-упоминание: U…/W… тегает человека, остальное остаётся текстом. */
function mention(owner) {
  if (!owner) return '';
  return /^[UW][A-Z0-9]{6,}$/.test(owner) ? `<@${owner}>` : owner;
}

/** Рекурсивно собираем все тесты: сюиты вложены по файлам и describe-блокам. */
function collect(node, file, acc) {
  const f = node.file || file;
  for (const spec of node.specs || []) {
    for (const t of spec.tests || []) {
      const last = (t.results || [])[t.results.length - 1] || {};
      acc.push({
        file: f,
        title: spec.title,
        project: t.projectName || '',
        status: t.status,
        duration: (t.results || []).reduce((sum, r) => sum + (r.duration || 0), 0),
        error: last.error ? last.error.message : null,
        // Подсказка «что проверить руками» живёт в самой спеке —
        // аннотацией manual, рядом с тестом, а не в отдельной таблице.
        manual: (t.annotations || []).find((a) => a.type === 'manual'),
      });
    }
  }
  for (const child of node.suites || []) collect(child, f, acc);
}

function build(report) {
  const tests = [];
  for (const suite of report.suites || []) collect(suite, suite.file, tests);

  const failed = tests.filter((t) => t.status === 'unexpected');
  const flaky = tests.filter((t) => t.status === 'flaky');

  // Одно сообщение на спеку: падения в кассе и в авторизации — разные истории
  // и чаще всего разные люди, мешать их в одну простыню смысла нет.
  const byFile = new Map();
  for (const t of failed) {
    if (!byFile.has(t.file)) byFile.set(t.file, []);
    byFile.get(t.file).push(t);
  }

  const messages = [];
  for (const [file, items] of byFile) {
    const inFile = tests.filter((t) => t.file === file && t.status !== 'skipped');
    const spent = inFile.reduce((sum, t) => sum + t.duration, 0);
    const who = mention(pick(cfg.owners, file));

    const head = [`:x: ${cfg.brand}`, pick(cfg.areas, file), who].filter(Boolean).join(' · ');
    const lines = [
      head,
      `${items.length} из ${inFile.length} упало · ${human(spent)} · ${file}`,
    ];

    for (const t of items.slice(0, cfg.maxFailures)) {
      const where = t.project ? ` (${t.project})` : '';
      lines.push(`• ${t.title}${where}`);
      lines.push(`Причина: ${shortError(t.error)}`);
      const hint = t.manual ? t.manual.description : pick(cfg.hints, file);
      lines.push(`Проверить руками: ${cfg.site} — ${hint}`);
    }
    if (items.length > cfg.maxFailures) {
      lines.push(`…и ещё ${items.length - cfg.maxFailures} — смотри полный отчёт`);
    }
    // Flaky не повод будить канал, но раз уж пишем — упомянем: он почти всегда
    // означает не сломанный сайт, а подтормозивший прокси или недокачанный бандл.
    if (flaky.length) lines.push(`Плюс ${flaky.length} flaky — прошли со второго раза`);

    messages.push(lines.join('\n'));
  }

  return {
    failed: failed.length,
    flaky: flaky.length,
    passed: tests.filter((t) => t.status === 'expected').length,
    skipped: tests.filter((t) => t.status === 'skipped').length,
    total: tests.length,
    duration: human((report.stats && report.stats.duration) || 0),
    messages,
  };
}

function main() {
  if (!fs.existsSync(REPORT)) {
    // Отчёта нет — значит прогон не состоялся вовсе. Это отдельная беда,
    // и молчать о ней нельзя: иначе сломанный запуск выглядит как зелёный.
    console.log(
      JSON.stringify({
        failed: 1,
        flaky: 0,
        passed: 0,
        skipped: 0,
        total: 0,
        duration: '0s',
        messages: [
          `:x: ${cfg.brand} · прогон не состоялся\n` +
            `Нет файла отчёта ${REPORT}. Playwright не запустился или упал до тестов — ` +
            'смотри логи запуска на сервере.',
        ],
      }),
    );
    return;
  }
  const report = JSON.parse(fs.readFileSync(REPORT, 'utf-8'));
  console.log(JSON.stringify(build(report)));
}

main();
