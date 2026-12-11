/**
 * Собирает availability-slack.json, вшивая src/logic.js в оба Code-узла.
 * Единственный источник логики — src/logic.js. Правим его, потом:
 *   node n8n/build.js
 */
const fs = require('fs');
const path = require('path');

const here = __dirname;
const logic = fs.readFileSync(path.join(here, 'src', 'logic.js'), 'utf8')
  .replace(/\nif \(typeof module[\s\S]*$/, '\n'); // экспорт в n8n не нужен

const CHECKS_CODE = `${logic}
// ——— склейка с n8n ———
return buildChecks().map((c) => ({ json: c }));
`;

const DECIDE_CODE = `${logic}
// ——— склейка с n8n ———
// Состояние живёт между запусками: счётчики провалов и «уже писали / ещё нет».
const sd = $getWorkflowStaticData('global');
sd.state = sd.state || {};

const checks = $('Что проверяем').all().map((i) => i.json);
const results = $input.all().map((i) => i.json);
const direct = $('Контроль напрямую').first().json;
const viaProxy = $('Контроль через прокси').first().json;

const { messages, summary } = decide({
  checks, results, direct, viaProxy, state: sd.state, now: Date.now(),
});

// Пустой массив обрывает ветку — в Slack ничего не уходит.
if (!messages.length) return [];
return messages.map((text) => ({ json: { text, summary } }));
`;

const http = (name, url, { proxy = false, basic = false, fromItem = false, x, y }) => ({
  parameters: {
    url: fromItem ? '={{ $json.url }}' : url,
    ...(basic ? { authentication: 'genericCredentialType', genericAuthType: 'httpBasicAuth' } : {}),
    ...(fromItem
      ? { sendHeaders: true, specifyHeaders: 'json', jsonHeaders: '={{ JSON.stringify($json.headers) }}' }
      : {}),
    options: {
      timeout: 20000,
      ...(proxy ? { proxy: '={{ $env.PROXY_URL }}' } : {}),
      // fullResponse — нужны код и заголовки, а не только тело.
      // neverError — 4xx/5xx не должны ронять ветку, их разбирает логика.
      response: { response: { fullResponse: true, neverError: true } },
    },
  },
  type: 'n8n-nodes-base.httpRequest',
  typeVersion: 4.2,
  position: [x, y],
  id: name,
  name,
  alwaysOutputData: true,
  onError: 'continueRegularOutput',
  ...(basic ? { credentials: { httpBasicAuth: { id: '', name: 'Стенды Starcrown (basic)' } } } : {}),
});

const code = (name, jsCode, x, y) => ({
  parameters: { jsCode },
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [x, y],
  id: name,
  name,
});

const nodes = [
  {
    parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 5 }] } },
    type: 'n8n-nodes-base.scheduleTrigger',
    typeVersion: 1.2,
    position: [0, 0],
    id: 'Каждые 5 минут',
    name: 'Каждые 5 минут',
  },
  http('Контроль напрямую', 'http://www.gstatic.com/generate_204', { x: 220, y: 0 }),
  http('Контроль через прокси', 'http://www.gstatic.com/generate_204', { proxy: true, x: 440, y: 0 }),
  code('Что проверяем', CHECKS_CODE, 660, 0),
  http('Запрос к брендам', null, { proxy: true, basic: true, fromItem: true, x: 880, y: 0 }),
  code('Решить, писать ли', DECIDE_CODE, 1100, 0),
  {
    parameters: {
      select: 'channel',
      channelId: { __rl: true, value: 'qa-alerts-lilabet-gocrown', mode: 'name' },
      text: '={{ $json.text }}',
      otherOptions: { mrkdwn: true },
    },
    type: 'n8n-nodes-base.slack',
    typeVersion: 2.3,
    position: [1320, 0],
    id: 'Написать в Slack',
    name: 'Написать в Slack',
    credentials: { slackApi: { id: '', name: '' } },
  },
];

const order = nodes.map((n) => n.name);
const connections = {};
for (let i = 0; i < order.length - 1; i++) {
  connections[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] };
}

const workflow = {
  name: 'Доступность LilaBet и GoCrown → Slack',
  nodes,
  connections,
  settings: {
    // Тело лобби — около 300 КБ. 288 прогонов в сутки забили бы историю
    // выполнений мусором, поэтому удачные прогоны не сохраняем.
    saveDataSuccessExecution: 'none',
    saveDataErrorExecution: 'all',
    saveExecutionProgress: false,
    executionTimeout: 300,
    timezone: 'Asia/Baku',
  },
  pinData: {},
};

const out = path.join(here, 'availability-slack.json');
fs.writeFileSync(out, `${JSON.stringify(workflow, null, 2)}\n`);
console.log(`собрано: ${out} (${nodes.length} узлов, ${(fs.statSync(out).size / 1024).toFixed(1)} КБ)`);
