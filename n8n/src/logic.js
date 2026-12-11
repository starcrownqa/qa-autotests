/**
 * Логика проверки доступности. Один источник на оба Code-узла workflow.
 * Чистые функции, без обращений к n8n — поэтому их можно гонять локально:
 *   node n8n/src/selftest.js
 */

const BRANDS = [
  { key: 'lilabet', name: 'LilaBet', host: 'https://lila.bet', marker: 'Lila' },
  { key: 'gocrown', name: 'GoCrown', host: 'https://gocrown.com', marker: 'GoCrown' },
];

// Сколько провалов подряд до алерта. 2 при интервале 5 минут = не шумим на одиночной сетевой икоте.
const THRESHOLD = 2;

// Гео-блок по тексту страницы НЕ ловится: SPA отдаёт весь словарь локализации
// разом, и фраза «cannot be accessed in your country» лежит в любом здоровом
// лобби. Проверено 25.11.2026 — поиск по телу давал ложное падение.
// Вместо этого требуем положительный признак: заголовок настоящего лобби.

/**
 * Проверки, которые уходят в ноду «Запрос к брендам».
 * Пороги подобраны по живому проду 25.11.2026 — см. n8n/README.md.
 */
function buildChecks() {
  const out = [];
  for (const b of BRANDS) {
    out.push({
      key: `${b.key}.lobby`,
      target: b.key,
      brand: b.name,
      label: 'Лобби',
      url: `${b.host}/en/games/categories/all/`,
      headers: {},
      expect: {
        status: 200,
        contentType: 'text/html',
        titleIncludes: ['Casino Games', b.marker],
        bodyIncludes: ['_next'],
      },
    });
    out.push({
      key: `${b.key}.bff`,
      target: b.key,
      brand: b.name,
      label: 'BFF',
      url: `${b.host}/bff/api/player/`,
      // Без этого заголовка платформа отвечает 406 на что угодно.
      headers: { Accept: 'application/vnd.s.v1+json' },
      expect: {
        status: 200,
        contentType: 'vnd\\.s\\.v1\\+json',
        jsonHas: 'language',
      },
    });
  }
  return out;
}

/** Короткая причина из ошибки ноды HTTP Request. */
function shortError(err) {
  if (!err) return '';
  const raw = typeof err === 'string' ? err : err.message || err.description || JSON.stringify(err);
  if (/ETIMEDOUT|ESOCKETTIMEDOUT|timeout/i.test(raw)) return 'таймаут';
  if (/ENOTFOUND|EAI_AGAIN/i.test(raw)) return 'имя не резолвится';
  if (/ECONNREFUSED/i.test(raw)) return 'соединение отвергнуто';
  if (/ECONNRESET/i.test(raw)) return 'соединение оборвано';
  if (/certificate|CERT_/i.test(raw)) return 'проблема с сертификатом';
  return String(raw).replace(/\s+/g, ' ').slice(0, 80);
}

/**
 * Сверяет один ответ с ожиданиями. Код 200 сам по себе ничего не доказывает:
 * прод умеет отдавать 200 и HTML там, где должен быть JSON API, — поэтому
 * проверяем ещё тип содержимого и маркеры в теле.
 */
function evaluate(check, res) {
  if (!res || res.error) return { ok: false, reason: shortError(res && res.error) || 'нет ответа' };

  const e = check.expect || {};
  const status = res.statusCode;
  if (typeof status !== 'number') return { ok: false, reason: 'нет кода ответа' };
  if (status !== e.status) return { ok: false, reason: `HTTP ${status}, ждали ${e.status}` };

  const headers = res.headers || {};
  const ct = String(headers['content-type'] || headers['Content-Type'] || '');
  if (e.contentType && !new RegExp(e.contentType, 'i').test(ct)) {
    return { ok: false, reason: `тип ответа «${ct || 'не указан'}»` };
  }

  // Нода HTTP Request с fullResponse кладёт тело в `data`, а не в `body`.
  // Проверено 11.12.2026: `res.body` там всегда undefined, и проверка JSON
  // падала с «Cannot use 'in' operator».
  const payload = res.body !== undefined && res.body !== null ? res.body : res.data;
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload == null ? '' : payload);

  if (e.titleIncludes) {
    const m = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = m ? m[1].trim() : '';
    if (!title) return { ok: false, reason: 'у страницы нет заголовка' };
    for (const needle of e.titleIncludes) {
      if (!title.includes(needle)) {
        return { ok: false, reason: `чужая страница, заголовок «${title.slice(0, 50)}»` };
      }
    }
  }

  for (const needle of e.bodyIncludes || []) {
    if (!body.includes(needle)) return { ok: false, reason: `в ответе нет «${needle}»` };
  }
  if (e.jsonHas) {
    let parsed;
    try {
      parsed = typeof payload === 'object' && payload !== null ? payload : JSON.parse(body);
    } catch (err) {
      return { ok: false, reason: 'ответ не разбирается как JSON' };
    }
    if (typeof parsed !== 'object' || parsed === null) {
      return { ok: false, reason: 'ответ не разбирается как JSON' };
    }
    if (!(e.jsonHas in parsed)) return { ok: false, reason: `в JSON нет поля «${e.jsonHas}»` };
  }
  return { ok: true, reason: '' };
}

function baku(ts) {
  return new Date(ts).toLocaleString('ru-RU', {
    timeZone: 'Asia/Baku',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function humanSpan(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'меньше минуты';
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  return `${h} ч ${m % 60} мин`;
}

/**
 * Ведёт счётчик провалов подряд и говорит, надо ли писать.
 * Возвращает null, когда состояние не изменилось, — молчим.
 */
function track(state, key, ok, now) {
  const s = (state[key] = state[key] || { fails: 0, alerted: false, since: null });
  if (ok) {
    const wasAlerted = s.alerted;
    const since = s.since;
    s.fails = 0;
    s.alerted = false;
    s.since = null;
    return wasAlerted ? { kind: 'recovered', since } : null;
  }
  s.fails += 1;
  if (!s.since) s.since = now;
  if (s.fails >= THRESHOLD && !s.alerted) {
    s.alerted = true;
    return { kind: 'down', since: s.since, fails: s.fails };
  }
  return null;
}

/**
 * Главное решение.
 * @param {object} a
 * @param {object[]} a.checks   — то, что отдала нода «Что проверяем»
 * @param {object[]} a.results  — ответы ноды «Запрос к брендам», в том же порядке
 * @param {object}   a.direct   — ответ контрольной ноды напрямую
 * @param {object}   a.viaProxy — ответ контрольной ноды через прокси
 * @param {object}   a.state    — статика workflow, меняется на месте
 * @param {number}   a.now
 * @returns {{messages: string[], summary: object}}
 */
function decide({ checks, results, direct, viaProxy, state, now }) {
  const messages = [];
  const controlExpect = { status: 204 };

  const netOk = evaluate({ expect: controlExpect }, direct).ok;
  const proxyOk = evaluate({ expect: controlExpect }, viaProxy).ok;

  // Сначала разбираемся с собой. Если лежим мы, про бренды мы просто ничего не знаем.
  const netEvent = track(state, 'self.net', netOk, now);
  if (netEvent) {
    messages.push(
      netEvent.kind === 'down'
        ? `:warning: *Проверка доступности ослепла* — у n8n нет сети наружу.\n` +
          `Статус LilaBet и GoCrown неизвестен, алерты по брендам придержаны.\n` +
          `С ${baku(netEvent.since)} (Баку)`
        : `:large_green_circle: Сеть у n8n вернулась, проверки снова идут. Были слепы ${humanSpan(now - netEvent.since)}.`,
    );
  }

  const proxyEvent = netOk ? track(state, 'self.proxy', proxyOk, now) : null;
  if (proxyEvent) {
    messages.push(
      proxyEvent.kind === 'down'
        ? `:warning: *Немецкий прокси не отвечает* — проверить бренды не через что.\n` +
          `Сеть у n8n при этом есть, значит дело в прокси, а не в платформе.\n` +
          `Статус LilaBet и GoCrown неизвестен, алерты по брендам придержаны.\n` +
          `С ${baku(proxyEvent.since)} (Баку)`
        : `:large_green_circle: Прокси вернулся, проверки брендов снова идут. Молчали ${humanSpan(now - proxyEvent.since)}.`,
    );
  }

  const trustworthy = netOk && proxyOk;
  const summary = { netOk, proxyOk, trustworthy, brands: {} };

  // Бренды оцениваем, только когда себе доверяем. Иначе замораживаем счётчики.
  for (const brand of BRANDS) {
    const mine = checks
      .map((c, i) => ({ check: c, res: results[i] }))
      .filter((p) => p.check.target === brand.key);
    if (!mine.length) continue;

    const verdicts = mine.map((p) => ({ ...p, verdict: evaluate(p.check, p.res) }));
    const broken = verdicts.filter((v) => !v.verdict.ok);
    const ok = broken.length === 0;
    summary.brands[brand.key] = { ok, broken: broken.map((v) => `${v.check.label}: ${v.verdict.reason}`) };

    if (!trustworthy) continue;

    const event = track(state, brand.key, ok, now);
    if (!event) continue;

    if (event.kind === 'down') {
      // Заголовок должен отличать «лежит целиком» от «открывается, но сломан»:
      // 24.11.2026 на LilaBet сайт работал, а вход отдавал 500 — заголовок
      // «не отвечает» увёл бы разбор не туда.
      const whole = broken.length === verdicts.length;
      const head = whole
        ? `:red_circle: *${brand.name} не отвечает*`
        : `:large_orange_circle: *${brand.name} работает не полностью*`;
      const alive = verdicts.filter((v) => v.verdict.ok).map((v) => v.check.label);
      const lines = broken.map((v) => `• ${v.check.label} — ${v.verdict.reason}`).join('\n');
      messages.push(
        `${head}\n` +
          `${lines}\n` +
          (alive.length ? `В порядке: ${alive.join(', ')}.\n` : '') +
          `Два прогона подряд, не разовая икота. Началось ${baku(event.since)} (Баку), гео DE.\n` +
          `${brand.host}`,
      );
    } else {
      messages.push(
        `:large_green_circle: *${brand.name} снова в норме*\n` +
          `Было не в порядке ${humanSpan(now - event.since)}. ${baku(now)} (Баку)`,
      );
    }
  }

  return { messages, summary };
}

if (typeof module === 'object' && module.exports) {
  module.exports = { BRANDS, THRESHOLD, buildChecks, evaluate, decide, track, baku, humanSpan, shortError };
}
