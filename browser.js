// Free browser worker for GitHub Actions.
// Two modes:
// 1) Queue mode (set by the schedule workflow): REQUEST_ID + REQUEST_URL +
//    RESULT_URL. Opens the URL, saves a JPEG screenshot and posts
//    { id, url, title, text, screenshot_b64 } back to RESULT_URL.
// 2) Manual mode (workflow_dispatch or tasks.json): opens tasks.json entries
//    (max 10) of { name, url, waitFor, fill } and writes output/<name>.txt and
//    output/<name>.png as a run artifact. TASK_URL env runs just that URL.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const MAX_TASKS = 10;
const OUT_DIR = path.join(__dirname, 'output');

function safeName(name, i) {
  const s = String(name || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return s || 'task_' + (i + 1);
}

function loadTasks() {
  const envUrl = (process.env.TASK_URL || '').trim();
  if (envUrl) {
    return [{ name: 'task', url: envUrl, waitFor: '', fill: {} }];
  }
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'tasks.json'), 'utf8'));
  const list = Array.isArray(raw) ? raw : [];
  return list.slice(0, MAX_TASKS);
}

async function fillFields(page, fill) {
  const entries = Object.entries(fill || {});
  for (const [selector, value] of entries) {
    try {
      if (/pass(word|wd)?|pwd/i.test(selector)) {
        console.log('skip password field: ' + selector);
        continue;
      }
      const el = page.locator(selector).first();
      await el.waitFor({ state: 'visible', timeout: 10000 });
      const meta = await el.evaluate((node) => ({
        type: (node.getAttribute('type') || '').toLowerCase(),
        autocomplete: (node.getAttribute('autocomplete') || '').toLowerCase(),
      }));
      if (meta.type === 'password' || meta.autocomplete.includes('password')) {
        console.log('skip password field: ' + selector);
        continue;
      }
      await el.fill(String(value));
      console.log('filled ' + selector);
    } catch (e) {
      console.log('could not fill ' + selector + ': ' + e.message);
    }
  }
}

async function queuedMode() {
  const id = (process.env.REQUEST_ID || '').trim();
  const url = (process.env.REQUEST_URL || '').trim();
  const resultUrl = (process.env.RESULT_URL || '').trim();
  let payload = { id, url };
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    try {
      console.log('opening ' + url);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(3000);
      const title = await page.title().catch(() => '');
      const text = await page.evaluate(() => (document.body ? document.body.innerText : ''));
      const shot = await page.screenshot({ type: 'jpeg', quality: 65, fullPage: false });
      payload = {
        id,
        url,
        title: String(title || '').slice(0, 300),
        text: String(text || '').slice(0, 9000),
        screenshot_b64: shot.toString('base64'),
      };
    } catch (e) {
      payload = { id, url, error: String((e && e.message) || e).slice(0, 500) };
    } finally {
      await page.close().catch(() => {});
    }
  } finally {
    await browser.close().catch(() => {});
  }
  const r = await fetch(resultUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  console.log('result post: ' + r.status + ' ' + (await r.text()).slice(0, 300));
}

async function manualMode() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tasks = loadTasks();
  if (!tasks.length) {
    console.log('No tasks. Nothing to do.');
    return;
  }
  console.log('Running ' + tasks.length + ' task(s)');
  const browser = await chromium.launch({ headless: true });
  try {
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      const name = safeName(task.name, i);
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      try {
        if (!task.url) throw new Error('missing url');
        console.log('[' + name + '] opening ' + task.url);
        await page.goto(task.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
        if (task.waitFor) {
          await page
            .waitForSelector(task.waitFor, { timeout: 15000 })
            .catch(() => console.log('waitFor selector not found: ' + task.waitFor));
        }
        await page.waitForTimeout(task.waitFor ? 1500 : 3000);
        if (task.fill && Object.keys(task.fill).length) {
          await fillFields(page, task.fill);
          await page.waitForTimeout(1000);
        }
        const text = await page.evaluate(() => (document.body ? document.body.innerText : ''));
        fs.writeFileSync(
          path.join(OUT_DIR, name + '.txt'),
          'URL: ' + task.url + '\n\n' + text + '\n'
        );
        await page.screenshot({ path: path.join(OUT_DIR, name + '.png'), fullPage: true });
        console.log('[' + name + '] saved text and screenshot');
      } catch (e) {
        fs.writeFileSync(
          path.join(OUT_DIR, name + '.txt'),
          'ERROR opening ' + (task.url || '') + ': ' + e.message + '\n'
        );
        console.log('[' + name + '] failed: ' + e.message);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

(async () => {
  if ((process.env.REQUEST_ID || '').trim() && (process.env.REQUEST_URL || '').trim() && (process.env.RESULT_URL || '').trim()) {
    await queuedMode();
  } else {
    await manualMode();
  }
})();
