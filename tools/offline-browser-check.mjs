import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const API = 'http://127.0.0.1:3000/api';
const APP = 'http://127.0.0.1:5175';
const DEBUG_PORT = 9333;
const BROWSER_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

function findBrowser() {
  const found = BROWSER_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(`找不到可用的浏览器，检查路径：${BROWSER_CANDIDATES.join('、')}`);
  }
  return found;
}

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

function login(username) {
  return api('/auth/login', { method: 'POST', body: { username, password: 'demo1234' } });
}

async function createFixture(teacherToken, adminToken) {
  const correct = ['A', 'B', 'C', 'D'];
  const questionIds = [];
  for (let index = 0; index < 4; index += 1) {
    const created = await api('/questions', {
      method: 'POST',
      token: adminToken,
      body: {
        type: 'SINGLE_CHOICE',
        status: 'ACTIVE',
        stemHtml: `<p>Offline browser question ${index + 1}</p>`,
        choices: [
          { key: 'A', html: 'first' },
          { key: 'B', html: 'second' },
          { key: 'C', html: 'third' },
          { key: 'D', html: 'fourth' },
        ],
        answerKey: { type: 'single_choice', correct: correct[index] },
        skillDomain: 'RW_INFORMATION_AND_IDEAS',
        sourceNote: 'Offline browser check',
      },
    });
    questionIds.push(created.id);
  }

  const title = `Offline browser check ${Date.now()}`;
  const exam = await api('/exams', { method: 'POST', token: teacherToken, body: { title } });
  await api(`/exams/${exam.id}`, {
    method: 'PUT',
    token: teacherToken,
    body: {
      title,
      sections: [
        {
          sectionKey: 's1',
          title: 'Reading and Writing',
          modules: [
            {
              moduleKey: 'm1',
              title: 'Module 1',
              durationSec: 60,
              allowReview: true,
              questionIds: [questionIds[0], questionIds[1]],
            },
            {
              moduleKey: 'm2',
              title: 'Module 2',
              durationSec: 300,
              allowReview: true,
              questionIds: [questionIds[2], questionIds[3]],
            },
          ],
        },
      ],
    },
  });
  const ready = await api(`/exams/${exam.id}/ready`, { method: 'POST', token: teacherToken });
  await api(`/exams/${exam.id}/roster`, {
    method: 'POST',
    token: teacherToken,
    body: { usernames: ['stu01'] },
  });
  return { title, code: ready.code, examId: exam.id };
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

function setOffline(offline) {
  return send('Network.emulateNetworkConditions', {
    offline,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
}

function secondsOf(text) {
  const matched = /^(\d+):(\d{2})$/.exec((text ?? '').trim());
  if (!matched) return null;
  return Number(matched[1]) * 60 + Number(matched[2]);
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

async function main() {
  const teacher = await login('teacher');
  const admin = await login('admin');
  const student = await login('stu01');
  const fixture = await createFixture(teacher.accessToken, admin.accessToken);
  const joinResult = await api('/student/join', {
    method: 'POST',
    token: student.accessToken,
    body: { code: fixture.code },
  });
  const attemptId = joinResult.attemptId;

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
    await send('Network.enable');

    const manifest = await fetch(`${APP}/manifest.webmanifest`);
    check('manifest 可访问', manifest.ok, String(manifest.status));
    const worker = await fetch(`${APP}/sw.js`);
    check('Service Worker 脚本可访问', worker.ok, String(worker.status));

    await goto(`${APP}/login`);
    const username = await evaluate(`(async () => {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'stu01', password: 'demo1234' })
      });
      const body = await response.json();
      localStorage.setItem('satmock.auth', JSON.stringify({ state: { token: body.accessToken, user: body.user }, version: 0 }));
      return body.user.username;
    })()`);
    check('页面内登录成功', username === 'stu01', username);

    await goto(`${APP}/student/attempts/${attemptId}`);
    await waitFor('答题页渲染', `document.body.innerText.includes('Question 1')`);
    await waitFor(
      'Service Worker 安装完成',
      `navigator.serviceWorker.getRegistration().then((registration) => Boolean(registration && registration.active))`,
      20000
    );

    const countdownExpression = `document.querySelector('.tabular-nums')?.textContent.trim() ?? ''`;
    const beforeText = await evaluate(countdownExpression);
    const beforeSeconds = secondsOf(beforeText);

    await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find(
        (item) => item.textContent.trim() === 'first'
      );
      button?.click();
      return Boolean(button);
    })()`);
    await sleep(600);
    check(
      '选择答案后高亮',
      await evaluate(`document.querySelectorAll('button.border-blue-600').length > 0`)
    );
    await sleep(2000);
    const laterSeconds = secondsOf(await evaluate(countdownExpression));
    check(
      '倒计时在走',
      beforeSeconds !== null && laterSeconds !== null && laterSeconds < beforeSeconds,
      `${beforeText} -> ${laterSeconds}`
    );

    await setOffline(true);
    await sleep(300);
    await goto(`${APP}/student/attempts/${attemptId}`);
    await waitFor('断网后重新打开答题页', `document.body.innerText.includes('Question 1')`, 20000);
    check('离线标记显示', await evaluate(`document.body.innerText.includes('离线中')`));
    check(
      '断网刷新后答案保留',
      await evaluate(`document.querySelectorAll('button.border-blue-600').length > 0`)
    );
    const restoredSeconds = secondsOf(await evaluate(countdownExpression));
    check(
      '断网刷新后剩余时间延续',
      restoredSeconds !== null && Math.abs(restoredSeconds - laterSeconds) <= 15,
      `${laterSeconds} -> ${restoredSeconds}`
    );

    try {
      await waitFor(
        '离线等待模块超时后进入下一个模块',
        `document.querySelector('header')?.innerText.includes('Module 2')`,
        90000
      );
    } catch (error) {
      const diagnosis = await evaluate(`(async () => {
        const record = await new Promise((resolve) => {
          const request = indexedDB.open('satmock-offline', 1);
          request.onsuccess = () => {
            const get = request.result.transaction('attempts', 'readonly').objectStore('attempts').get('${attemptId}');
            get.onsuccess = () => resolve(get.result ?? null);
            get.onerror = () => resolve(null);
          };
          request.onerror = () => resolve(null);
        });
        return {
          visibility: document.visibilityState,
          countdown: document.querySelector('.tabular-nums')?.textContent.trim() ?? '',
          header: document.body.innerText.split('\\n').slice(0, 6),
          modules: record ? record.moduleStates.map((item) => [item.moduleId, item.status, item.deadlineEpochMs]) : null,
          nowMs: Date.now(),
          clockOffsetMs: record ? record.clockOffsetMs : null,
        };
      })()`);
      console.log('页面诊断', JSON.stringify(diagnosis));
      throw error;
    }
    check('离线模块超时自动推进', true);

    await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find(
        (item) => item.textContent.trim() === 'third'
      );
      button?.click();
      return Boolean(button);
    })()`);
    await sleep(600);

    const submitClicked = await evaluate(`(() => {
      const button = [...document.querySelectorAll('header button')].find(
        (item) => item.textContent.replace(/\\s+/g, '') === '交卷'
      );
      button?.click();
      return Boolean(button);
    })()`);
    check('点击交卷按钮', submitClicked === true);
    await waitFor('交卷确认框', `document.body.innerText.includes('确认交卷')`);
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('.ant-modal button')].find(
        (item) => item.textContent.includes('确认交卷')
      );
      button?.click();
      return Boolean(button);
    })()`);
    await waitFor(
      '离线交卷留存提示',
      `document.body.innerText.includes('答卷已保存在本机，等待上传')`,
      15000
    );
    check('离线交卷进入本机队列', true);

    const beforeUpload = await api(`/attempts/${attemptId}`, { token: teacher.accessToken });
    check('离线交卷尚未到达服务端', beforeUpload.status === 'IN_PROGRESS', beforeUpload.status);

    await setOffline(false);
    await waitFor('联网后自动上传', `document.body.innerText.includes('已交卷')`, 60000);
    check('联网后自动上传成功', true);

    const detail = await api(`/attempts/${attemptId}`, { token: teacher.accessToken });
    check('服务端收到答卷', detail.status === 'SUBMITTED', detail.status);
    check('服务端判分', detail.rawScore === 2 && detail.maxScore === 4, `${detail.rawScore}/${detail.maxScore}`);

    await setOffline(true);
    await sleep(500);
    await goto(`${APP}/student`);
    await waitFor('离线打开应用外壳', `document.body.innerText.includes('输入试卷短码')`, 20000);
    check('离线可打开 PWA 外壳', true);

    const registration = await evaluate(
      `navigator.serviceWorker.getRegistration().then((item) => (item ? item.scope : null))`
    );
    check('Service Worker 作用域覆盖根路径', typeof registration === 'string', String(registration));

    await setOffline(false);
  } finally {
    chrome.kill();
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // 浏览器退出后目录可能仍被占用，忽略
    }
  }

  if (failures.length > 0) {
    throw new Error(`离线浏览器检查未通过：${failures.join('、')}`);
  }
  console.log('离线浏览器检查通过');
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exitCode = 1;
});
