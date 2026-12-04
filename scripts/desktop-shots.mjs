// Снимки читалки на компьютере и планшете (≥ 900 px) — для визуальной проверки нового интерфейса.
//   node scripts/desktop-shots.mjs <папка> [light|dark] [ширины через запятую]
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(root, 'dist/desktop-shots'));
const theme = process.argv[3] || 'light';
const widths = (process.argv[4] || '1024,1440,1920').split(',').map(Number);
const H = { 900: 1200, 1024: 768, 1280: 800, 1366: 768, 1440: 900, 1920: 1080, 2560: 1440 };
await mkdir(out, { recursive: true });
const dist = path.join(root, 'dist/pwa');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  // та же сборка, что на диске — иначе приложение решит, что вышла новая, и перезагрузится посреди проверки
  if (p.endsWith('/versions.json')) {
    const v = JSON.parse(await readFile(path.join(dist, 'version.json'), 'utf8').catch(() => '{"build":"0"}'));
    return res.end(JSON.stringify({ latest: v.build, versions: [v] }));
  }
  try {
    const body = await readFile(path.join(dist, p));
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    // адреса глав (/bible/...) — та же страница
    if (!path.extname(p)) {
      res.writeHead(200, { 'content-type': TYPES['.html'] });
      return res.end(await readFile(path.join(dist, 'index.html')));
    }
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: H[w] || Math.round(w * 0.6) }, deviceScaleFactor: 1, serviceWorkers: 'block', locale: 'ru-RU' });
  await ctx.addInitScript((th) => {
    if (!sessionStorage.getItem('ds-init')) {
      sessionStorage.setItem('ds-init', '1');
      localStorage.setItem('aob.settings', JSON.stringify({ v: 2, theme: th }));
    }
  }, theme);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector('.verse', { timeout: 60000 });
  await page.waitForFunction(async () => {
    const r = indexedDB.open('ao-bible');
    const db = await new Promise((ok) => (r.onsuccess = () => ok(r.result)));
    const n = await new Promise((ok) => {
      const q = db.transaction('modules').objectStore('modules').count();
      q.onsuccess = () => ok(q.result);
    });
    return n >= 5;
  }, null, { timeout: 120000, polling: 1000 }).catch(() => {});
  await page.waitForLoadState('load');
  await page.waitForSelector('.verse', { timeout: 60000 });
  await page.waitForTimeout(3000);
  for (let i = 0; i < 5 && (await page.locator('.sheet').count()); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(450);
  }
  const shot = async (name) => {
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, `${w}-${theme}-${name}.png`) });
  };
  const step = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      errors.push(`${name}: ${e.message.split(String.fromCharCode(10))[0]}`);
    }
  };
  await shot('1-reader');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  // Поиск: ссылка и слово
  await step('search-ref', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.type('Ин 3:16');
    await page.waitForSelector('.dk-search-item');
    await shot('2-search-ref');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#v-3-16', { timeout: 15000 });
    await shot('3-john316');
  });
  await step('search-word', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.type('не бойся');
    await page.waitForSelector('.dk-search-item mark', { timeout: 20000 });
    await shot('4-search-word');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });
  // Выделение стиха (правая кнопка) и «Всё о стихе»
  await step('select', async () => {
    await page.click('#v-3-16 .vt', { button: 'right' });
    await page.waitForSelector('.selection-bar', { timeout: 5000 });
    await shot('5-selection');
    await page.keyboard.press('Escape');
  });
  await step('guide', async () => {
    await page.click('.dk-top [aria-label="Всё о стихе"]');
    await page.waitForSelector('.dk-right .dk-dock-sheet');
    await page.waitForTimeout(1500);
    await shot('6-guide');
    await page.click('.dk-study-tabs [aria-label="Сравнение переводов"]');
    await page.waitForTimeout(1200);
    await shot('7-compare');
    await page.click('.dk-study-tabs [aria-label="Комментарии"]');
    await page.waitForTimeout(1200);
    await shot('7b-commentary');
  });
  await step('settings', async () => {
    await page.click('.dk-top [aria-label="Оформление текста"]');
    await page.waitForTimeout(800);
    await shot('8-settings');
    await page.click('.dk-top [aria-label="Оформление текста"]');
  });
  await step('translation', async () => {
    const drawer = !(await page.locator('.dk-module-btn').isVisible());
    if (drawer) await page.click('.dk-top [aria-label="Книги и главы"]');
    await page.click('.dk-module-btn');
    await shot('9-translation-menu');
    await page.keyboard.press('Escape');
    if (drawer) await page.click('.dk-scrim', { position: { x: w - 40, y: 300 } });
  });
  // Ширина панелей мышью: книги шире на 80, главы на 60, правая — на 100
  await step('resize', async () => {
    if (!(await page.locator('.dk-col-books .dk-resize').isVisible())) return;
    const drag = async (sel, dx) => {
      const b = await page.locator(sel).boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + 300);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width / 2 + dx, b.y + 300, { steps: 8 });
      await page.mouse.up();
    };
    await drag('.dk-col-books .dk-resize', 80);
    await drag('.dk-col-chapters .dk-resize', 60);
    if (await page.locator('.dk-right .dk-resize').count()) await drag('.dk-right .dk-resize', -100);
    const ws = await page.evaluate(() => ['.dk-books', '.dk-chapters', '.dk-right'].map((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().width || 0)));
    console.log(`${w}: ширины после перетаскивания ${ws.join(' / ')}`);
    await shot('12-resized');
    for (const s of ['.dk-col-books .dk-resize', '.dk-col-chapters .dk-resize', '.dk-right .dk-resize']) if (await page.locator(s).count()) await page.dblclick(s);
  });
  await step('drawer', async () => {
    const drawerBtn = page.locator('.dk-top [aria-label="Книги и главы"]');
    if (await drawerBtn.count()) {
      await drawerBtn.click();
      await shot('10-drawer');
      await page.click('.dk-scrim', { position: { x: w - 40, y: 300 } }).catch(() => page.keyboard.press('Escape'));
    }
  });
  await step('more', async () => {
    await page.click('.dk-top .dk-group-end .dk-icon-btn');
    await shot('11-more');
    await page.keyboard.press('Escape');
  });
  const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(`${w}: горизонтальная прокрутка ${overflow}/${overflow2}px${errors.length ? '; ошибки: ' + errors.join(' | ') : ''}`);
  await ctx.close();
}
await browser.close();
server.close();
