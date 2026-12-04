// Визуальная проверка мобильной читалки: она не должна меняться (решение владельца 04.12.2026).
// Снимает одни и те же состояния на ширинах телефона и iPad в портрете (всё уже 900 px) в светлой и тёмной теме
// и сравнивает с эталоном.
//   node scripts/mobile-regress.mjs capture <папка>         — снять снимки с dist/pwa
//   node scripts/mobile-regress.mjs compare <эталон> <новые> — сравнить попиксельно (отличия — в <новые>/diff)
import http from 'node:http';
import { readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [mode, a, b] = process.argv.slice(2);
const exe = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const VIEWPORTS = [
  ['320', 320, 640],
  ['375', 375, 812],
  ['390', 390, 844],
  ['430', 430, 932],
  ['768', 768, 1024],
  ['834', 834, 1194],
  ['932x430', 932, 430], // телефон в альбомной ориентации — тоже мобильная читалка
];
const THEMES = ['light', 'dark'];

async function serve(dist) {
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (p.endsWith('/versions.json')) {
      const v = JSON.parse(await readFile(path.join(dist, 'version.json'), 'utf8').catch(() => '{"build":"local"}'));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ latest: v.build, versions: [{ ...v, notes: 'локальная сборка' }] }));
    }
    try {
      const body = await readFile(path.join(dist, p));
      res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, r));
  return { server, url: `http://localhost:${server.address().port}/` };
}

async function capture(out) {
  await mkdir(out, { recursive: true });
  const { server, url } = await serve(path.join(root, 'dist/pwa'));
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const errors = [];
  for (const [name, width, height] of VIEWPORTS) {
    for (const theme of THEMES) {
      const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block', locale: 'ru-RU', reducedMotion: 'reduce' });
      await ctx.addInitScript((th) => {
        if (!sessionStorage.getItem('mr-init')) {
          sessionStorage.setItem('mr-init', '1');
          localStorage.setItem('aob.settings', JSON.stringify({ v: 2, theme: th }));
        }
      }, theme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${name}-${theme}: ${e.message}`));
      const closeSheets = async () => {
        for (let i = 0; i < 5 && (await page.locator('.sheet').count()); i++) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(450);
        }
      };
      const shot = async (step) => {
        await page.waitForTimeout(900);
        // фон «Стиха дня» выбирается случайно — закрываем маской
        await page.screenshot({ path: path.join(out, `${name}-${theme}-${step}.png`), mask: [page.locator('.today-photo')] });
      };
      await page.goto(url);
      await page.waitForSelector('.verse', { timeout: 60000 });
      // первый запуск: дожидаемся установки стартовых модулей, затем закрываем «Приветствие» / «Что нового»
      await page.waitForFunction(async () => {
        const r = indexedDB.open('ao-bible');
        const db = await new Promise((ok) => (r.onsuccess = () => ok(r.result)));
        const n = await new Promise((ok) => {
          const q = db.transaction('modules').objectStore('modules').count();
          q.onsuccess = () => ok(q.result);
        });
        return n >= 5;
      }, null, { timeout: 120000, polling: 1000 });
      await page.waitForTimeout(2500);
      await closeSheets();
      await page.click('.pane-slot.first .tb-ref');
      await page.fill('#ref-input', 'Нав 13:32');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#v-13-32');
      await page.waitForTimeout(1500);
      await shot('1-reader');
      // выбор места
      await closeSheets();
      await page.click('.pane-slot.first .tb-ref');
      await shot('2-ref');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
      // выделение стиха долгим нажатием
      const box = await page.locator('#v-13-33 .vt').boundingBox();
      await page.mouse.move(box.x + 30, box.y + 10);
      await page.mouse.down();
      await page.waitForTimeout(700);
      await page.mouse.up();
      await page.waitForSelector('.selection-bar', { timeout: 5000 }).catch(() => errors.push(`${name}-${theme}: нет панели выделения`));
      await shot('3-selection');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      for (const tab of ['search', 'saved', 'more', 'plans']) {
        await closeSheets();
        await page.click(`.tabbar .tab-${tab}`);
        await shot(`4-${tab}`);
        await page.keyboard.press('Escape');
        await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => {});
        await page.waitForTimeout(300);
      }
      await ctx.close();
      console.log(`снято: ${name} ${theme}`);
    }
  }
  await browser.close();
  server.close();
  if (errors.length) console.log('Ошибки:\n' + errors.join('\n'));
}

async function compare(base, next) {
  const files = (await readdir(base)).filter((f) => f.endsWith('.png'));
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const page = await browser.newPage();
  await mkdir(path.join(next, 'diff'), { recursive: true });
  let bad = 0;
  for (const f of files) {
    const A = await readFile(path.join(base, f));
    const B = await readFile(path.join(next, f)).catch(() => null);
    if (!B) {
      console.log(`НЕТ   ${f}`);
      bad++;
      continue;
    }
    if (A.equals(B)) continue;
    const r = await page.evaluate(async ([x, y]) => {
      const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = 'data:image/png;base64,' + s; });
      const [ia, ib] = await Promise.all([load(x), load(y)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return { size: true };
      const c = document.createElement('canvas');
      c.width = ia.width;
      c.height = ia.height;
      const g = c.getContext('2d');
      g.drawImage(ia, 0, 0);
      const da = g.getImageData(0, 0, c.width, c.height);
      g.drawImage(ib, 0, 0);
      const db = g.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < da.data.length; i += 4) {
        const d = Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2]);
        if (d > 24) {
          n++;
          db.data[i] = 255; db.data[i + 1] = 0; db.data[i + 2] = 80;
        }
      }
      g.putImageData(db, 0, 0);
      return { n, total: da.data.length / 4, png: c.toDataURL('image/png').split(',')[1] };
    }, [A.toString('base64'), B.toString('base64')]);
    if (r.size) {
      console.log(`РАЗМЕР ${f}`);
      bad++;
    } else if (r.n / r.total < 0.0005) {
      // до 0,05 % — сглаживание краёв значков и шрифта, от запуска к запуску разное
      console.log(`шум  ${f}: ${r.n} пикс.`);
    } else if (r.n > 0) {
      console.log(`ОТЛ  ${f}: ${r.n} пикс. (${((r.n / r.total) * 100).toFixed(3)} %)`);
      await writeFile(path.join(next, 'diff', f), Buffer.from(r.png, 'base64'));
      bad++;
    }
  }
  await browser.close();
  console.log(bad ? `Отличий: ${bad} из ${files.length}` : `Совпадают все ${files.length} снимков`);
  process.exitCode = bad ? 1 : 0;
}

if (mode === 'capture' && a) await capture(path.resolve(a));
else if (mode === 'compare' && a && b) await compare(path.resolve(a), path.resolve(b));
else console.log('node scripts/mobile-regress.mjs capture <папка> | compare <эталон> <новые>');
