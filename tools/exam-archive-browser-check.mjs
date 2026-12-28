import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const API = 'http://127.0.0.1:3000/api';
const APP = 'http://127.0.0.1:5175';
const DEBUG_PORT = 9334;
const BROWSER_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

const failures = [];

function check(label, condition, detail = '') {
  const suffix = detail === '' ? '' : ` -> ${detail}`;
  if (condition) {
    console.log(`PASS ${label}${suffix}`);
  } else {
    failures.push(label);
    console.log(`FAIL ${label}${suffix}`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`${method} ${path} 失败：${response.status} ${JSON.stringify(payload)}`);
  }
  return payload;
}

function findBrowser() {
  const found = BROWSER_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(`找不到可用的浏览器，检查路径：${BROWSER_CANDIDATES.join('、')}`);
  }
  return found;
}

let socket;
let nextId = 1;
const pending = new Map();

function send(method, params = {}) {
  const id = nextId;
  nextId += 1;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function connect(wsUrl) {
  socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('无法连接浏览器调试端口')), { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id === undefined || !pending.has(message.id)) return;
    const handlers = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) handlers.reject(new Error(message.error.message));
    else handlers.resolve(message.result);
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(`页面脚本出错：${result.exceptionDetails.text}`);
  }
  return result.result.value;
}

async function waitFor(label, expression, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await evaluate(expression).catch(() => undefined);
    if (value) return value;
    await sleep(200);
  }
  throw new Error(`等待超时：${label}`);
}

async function goto(url) {
  await send('Page.navigate', { url });
  await waitFor(`加载 ${url}`, `document.readyState === 'complete'`, 20000);
}

async function openDebugTarget() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(
        `http://127.0.0.1:${DEBUG_PORT}/json/new?${encodeURIComponent('about:blank')}`,
        { method: 'PUT' }
      );
      if (response.ok) {
        const target = await response.json();
        return target.webSocketDebuggerUrl;
      }
    } catch {
      // 浏览器还没起来
    }
    await sleep(200);
  }
  throw new Error('无法打开浏览器调试目标');
}

function rowExpression(title) {
  return `(() => {
    const rows = [...document.querySelectorAll('.ant-table-tbody tr')];
    return rows.find((row) => row.innerText.includes(${JSON.stringify(title)})) ?? null;
  })()`;
}

function clickInRow(title, label) {
  return `(() => {
    const rows = [...document.querySelectorAll('.ant-table-tbody tr')];
    const row = rows.find((item) => item.innerText.includes(${JSON.stringify(title)}));
    if (!row) return false;
    const button = [...row.querySelectorAll('button')].find(
      (item) => item.textContent.replace(/\\s+/g, '') === ${JSON.stringify(label)}
    );
    if (!button) return false;
    button.click();
    return true;
  })()`;
}

function rowButtonDisabled(title, label) {
  return `(() => {
    const rows = [...document.querySelectorAll('.ant-table-tbody tr')];
    const row = rows.find((item) => item.innerText.includes(${JSON.stringify(title)}));
    if (!row) return null;
    const button = [...row.querySelectorAll('button')].find(
      (item) => item.textContent.replace(/\\s+/g, '') === ${JSON.stringify(label)}
    );
    return button ? button.disabled : null;
  })()`;
}

async function main() {
  const teacher = await api('/auth/login', {
    method: 'POST',
    body: { username: 'teacher', password: 'demo1234' },
  });
  const admin = await api('/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'demo1234' },
  });
  const student = await api('/auth/login', {
    method: 'POST',
    body: { username: 'stu01', password: 'demo1234' },
  });
  const stamp = Date.now();
  const deletableTitle = `Archive browser check delete ${stamp}`;
  const keptTitle = `Archive browser check keep ${stamp}`;

  const deletable = await api('/exams', {
    method: 'POST',
    token: teacher.accessToken,
    body: { title: deletableTitle },
  });

  const question = await api('/questions', {
    method: 'POST',
    token: admin.accessToken,
    body: {
      type: 'SINGLE_CHOICE',
      status: 'ACTIVE',
      stemHtml: '<p>Archive browser question</p>',
      choices: [
        { key: 'A', html: 'first' },
        { key: 'B', html: 'second' },
        { key: 'C', html: 'third' },
        { key: 'D', html: 'fourth' },
      ],
      answerKey: { type: 'single_choice', correct: 'A' },
      skillDomain: 'RW_INFORMATION_AND_IDEAS',
      sourceNote: 'Archive browser check',
    },
  });

  const kept = await api('/exams', {
    method: 'POST',
    token: teacher.accessToken,
    body: { title: keptTitle },
  });
  await api(`/exams/${kept.id}`, {
    method: 'PUT',
    token: teacher.accessToken,
    body: {
      title: keptTitle,
      sections: [
        {
          sectionKey: 's1',
          title: 'Reading and Writing',
          modules: [
            {
              moduleKey: 'm1',
              title: 'Module 1',
              durationSec: 600,
              allowReview: true,
              questionIds: [question.id],
            },
          ],
        },
      ],
    },
  });
  const ready = await api(`/exams/${kept.id}/ready`, { method: 'POST', token: teacher.accessToken });
  await api(`/exams/${kept.id}/roster`, {
    method: 'POST',
    token: teacher.accessToken,
    body: { usernames: ['stu01'] },
  });
  await api('/student/join', {
    method: 'POST',
    token: student.accessToken,
    body: { code: ready.code },
  });

  const profileDir = mkdtempSync(join(tmpdir(), 'satmock-chrome-'));
  const chrome = spawn(
    findBrowser(),
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    await connect(await openDebugTarget());
    await send('Page.enable');
    await send('Runtime.enable');

    await goto(`${APP}/login`);
    await evaluate(`(async () => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'teacher', password: 'demo1234' })
      });
      const body = await response.json();
      localStorage.setItem('satmock.auth', JSON.stringify({ state: { token: body.accessToken, user: body.user }, version: 0 }));
      return body.user.username;
    })()`);

    await goto(`${APP}/admin/exams`);
    await waitFor('套题列表渲染', `document.body.innerText.includes(${JSON.stringify(deletableTitle)})`);
    check(
      '无答卷的套题显示可用删除',
      (await evaluate(rowButtonDisabled(deletableTitle, '删除'))) === false
    );
    check(
      '有答卷的套题删除按钮禁用',
      (await evaluate(rowButtonDisabled(keptTitle, '删除'))) === true
    );

    await evaluate(clickInRow(deletableTitle, '归档'));
    await waitFor(
      '归档后从默认列表消失',
      `!document.body.innerText.includes(${JSON.stringify(deletableTitle)})`,
      10000
    );
    check('归档后默认列表不再显示', true);

    await evaluate(`document.querySelector('.ant-switch')?.click()`);
    await waitFor(
      '显示已归档后重新出现',
      `document.body.innerText.includes(${JSON.stringify(deletableTitle)})`,
      10000
    );
    check(
      '归档列表显示归档标记',
      await evaluate(`document.body.innerText.includes('已归档')`)
    );

    await evaluate(clickInRow(deletableTitle, '删除'));
    await waitFor('删除确认框', `document.body.innerText.includes('永久删除这套题')`);
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('.ant-popconfirm button')].find(
        (item) => item.textContent.replace(/\\s+/g, '') === '永久删除'
      );
      button?.click();
      return Boolean(button);
    })()`);
    await waitFor(
      '删除后从列表消失',
      `!document.body.innerText.includes(${JSON.stringify(deletableTitle)})`,
      10000
    );
    check('永久删除后从列表消失', true);

    const removedResponse = await fetch(`${API}/exams/${deletable.id}`, {
      headers: { Authorization: `Bearer ${teacher.accessToken}` },
    });
    check('服务端已删除套题', removedResponse.status === 404, String(removedResponse.status));

    await evaluate(clickInRow(keptTitle, '归档'));
    await waitFor(
      '有答卷的套题可以归档',
      `!document.body.innerText.includes(${JSON.stringify(keptTitle)})`,
      10000
    );
    check('有答卷的套题归档成功', true);
  } finally {
    chrome.kill();
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // 浏览器退出后目录可能仍被占用，忽略
    }
  }

  if (failures.length > 0) {
    throw new Error(`归档浏览器检查未通过：${failures.join('、')}`);
  }
  console.log('归档浏览器检查通过');
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exitCode = 1;
});
