// Free browser worker for GitHub Actions.
// Reads tasks.json: a list (max 10) of { name, url, waitFor, fill }.
// If the TASK_URL env var is set, runs only that URL as a single task.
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

(async () => {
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
})();
