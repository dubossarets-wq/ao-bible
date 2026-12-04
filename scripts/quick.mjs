// Быстрая выкладка правки в основное (оба адреса: github.io/ao-bible и aobible.app) — секунды, а не минуты.
//
//   node scripts/quick.mjs "Что сделано" [--git файл1 файл2 …]
//
// С --git те же файлы одновременно коммитятся и отправляются в origin main (параллельно с публикацией).
//
// Собирает только код и стили (esbuild) и подставляет их в уже собранную dist/pwa/index.html; модули,
// иконки, планы не трогает (их выкладывает полная сборка — node scripts/release.mjs prod). Публикует
// из постоянных копий веток gh-pages (G:/Kolos/Служебное/pages/<сайт>), отправляя только изменившиеся
// файлы: index.html, version.json, sw.js, i18n, versions/<метка>/index.html, versions.json.
// Нужна хотя бы одна полная сборка (dist/pwa). Smoke-тест не запускается.
import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist/pwa');
const PAGES = 'G:/Kolos/Служебное/pages';
const argv = process.argv.slice(2);
const gi = argv.indexOf('--git');
const gitFiles = gi >= 0 ? argv.slice(gi + 1) : [];
const notes = (gi >= 0 ? argv.slice(0, gi) : argv).join(' ').trim() || process.env.DEPLOY_NOTES || 'Правка';
const t0 = Date.now();
const git = async (args, cwd) => (await run('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
// Коммит исходников — сразу, параллельно со сборкой; push в main — после push сайта в тот же репозиторий
// (одновременные push в один репозиторий GitHub отклоняет, и сайт уходил бы со второй попытки, ~10 с)
let siteReady;
const siteGate = new Promise((ok) => (siteReady = ok));
const source = gitFiles.length
  ? (async () => {
      await git(['add', '--', ...gitFiles], root);
      await git(['commit', '-q', '-m', notes, '-m', 'Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>'], root);
      await siteGate;
      await git(['push', '-q', 'origin', 'main'], root);
      return `git: коммит и push — ${((Date.now() - t0) / 1000).toFixed(1)} с`;
    })().catch((e) => `git: ОШИБКА — ${e.message.split(String.fromCharCode(10))[0]}`)
  : null;

if (!existsSync(path.join(dist, 'index.html'))) {
  console.error('Нет dist/pwa — сначала полная сборка: node scripts/release.mjs prod');
  process.exit(1);
}
const VERSION = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
const BUILT_AT = new Date();
const BUILD = BUILT_AT.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

// Код и стили — как в build.mjs (bundle(true))
const res = await build({
  entryPoints: [path.join(root, 'src/main.jsx')],
  bundle: true,
  minify: true,
  write: false,
  outdir: 'out',
  format: 'iife',
  target: ['es2020', 'safari15'],
  jsx: 'automatic',
  loader: { '.json': 'json' },
  define: { 'process.env.NODE_ENV': '"production"', __PWA__: 'true', __NATIVE__: 'false', __BUILD__: JSON.stringify(BUILD), __CHANNEL__: '"prod"' },
  legalComments: 'none',
  alias: Object.fromEntries(['@capacitor/core', '@capacitor/share', '@capacitor/clipboard', '@capacitor/filesystem', '@capacitor/local-notifications', '@capawesome/capacitor-app-update', '@capgo/capacitor-media-session'].map((m) => [m, path.join(root, 'src/core/native-stub.js')])),
});
const js = res.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
const css = res.outputFiles.find((f) => f.path.endsWith('.css')).text;

// Подставляем в готовую страницу: стили — последний <style> перед </head>, код — <script> после #root
let html = await readFile(path.join(dist, 'index.html'), 'utf8');
const headEnd = html.indexOf('</head>');
const sEnd = html.lastIndexOf('</style>', headEnd);
const sStart = html.lastIndexOf('<style>', sEnd);
html = html.slice(0, sStart) + '<style>' + css + html.slice(sEnd);
const rootDiv = html.indexOf('<div id="root"></div>');
const jStart = html.indexOf('<script>', rootDiv);
const jEnd = html.lastIndexOf('</script>');
html = html.slice(0, jStart) + '<script>' + js + html.slice(jEnd);
await writeFile(path.join(dist, 'index.html'), html);
await writeFile(path.join(dist, 'version.json'), JSON.stringify({ version: VERSION, build: BUILD, date: BUILT_AT.toISOString() }));
const sw = (await readFile(path.join(dist, 'sw.js'), 'utf8')).replace(/const CACHE = 'aob-shell-[\d-]+'/, `const CACHE = 'aob-shell-${BUILD}'`);
await writeFile(path.join(dist, 'sw.js'), sw);
await mkdir(path.join(dist, 'i18n'), { recursive: true });
for (const f of (await readdir(path.join(root, 'src/i18n'))).filter((f) => f.endsWith('.json'))) {
  await writeFile(path.join(dist, 'i18n', f), JSON.stringify(JSON.parse(await readFile(path.join(root, 'src/i18n', f), 'utf8'))));
}
console.log(`сборка: ${((Date.now() - t0) / 1000).toFixed(1)} с, index.html ${(html.length / 1024).toFixed(0)} КБ`);

const name = await git(['config', 'user.name'], root);
const email = await git(['config', 'user.email'], root);
const origin = await git(['remote', 'get-url', 'origin'], root);
const SITES = [
  { key: 'ao-bible', label: 'ОСНОВНОЕ', remote: origin },
  { key: 'aobible.app', label: 'ОСНОВНОЕ (aobible.app)', remote: 'https://github.com/dubossarets-wq/aobible.app.git' },
];

async function publish(site) {
  const dir = path.join(PAGES, site.key);
  if (!existsSync(path.join(dir, '.git'))) {
    console.log(`${site.label}: первая копия ветки gh-pages (один раз, долго)…`);
    await mkdir(PAGES, { recursive: true });
    await git(['clone', '-q', '--depth', '1', '--branch', 'gh-pages', site.remote, dir], PAGES);
    for (const [k, v] of [['core.autocrlf', 'false'], ['user.name', name], ['user.email', email]]) await git(['config', k, v], dir);
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    await cp(path.join(dist, 'index.html'), path.join(dir, 'index.html'));
    await cp(path.join(dist, 'version.json'), path.join(dir, 'version.json'));
    await cp(path.join(dist, 'sw.js'), path.join(dir, 'sw.js'));
    await cp(path.join(dist, 'i18n'), path.join(dir, 'i18n'), { recursive: true });
    const vdir = path.join(dir, 'versions', BUILD);
    await mkdir(vdir, { recursive: true });
    await writeFile(path.join(vdir, 'index.html'), html.replace('<head>', '<head>\n<base href="../../">'));
    const listPath = path.join(dir, 'versions.json');
    const list = existsSync(listPath) ? JSON.parse(await readFile(listPath, 'utf8')) : { versions: [] };
    list.versions = [{ build: BUILD, date: BUILT_AT.toISOString(), version: VERSION, notes }, ...list.versions.filter((v) => v.build !== BUILD)];
    list.latest = BUILD;
    await writeFile(listPath, JSON.stringify(list, null, 1));
    await git(['add', 'index.html', 'version.json', 'sw.js', 'i18n', `versions/${BUILD}`, 'versions.json'], dir);
    await git(['commit', '-q', '-m', `Версия ${BUILD}: ${notes}`], dir);
    const tp = Date.now();
    try {
      await git(['push', '-q', site.remote, 'HEAD:gh-pages'], dir);
      return `${site.label} — опубликовано: ${BUILD} — ${notes} (всего версий: ${list.versions.length}; push ${((Date.now() - tp) / 1000).toFixed(1)} с${attempt ? ', со второй попытки' : ''})`;
    } catch (e) {
      if (attempt) throw e;
      console.log(`${site.label}: push отклонён (${((Date.now() - tp) / 1000).toFixed(1)} с) — ${e.message.split(String.fromCharCode(10)).filter(Boolean).slice(-1)[0]}`);
      // Ветку обновила полная выкладка (release.mjs) — берём свежую и повторяем
      await git(['fetch', '-q', '--depth', '1', site.remote, 'gh-pages'], dir);
      await git(['reset', '-q', '--hard', 'FETCH_HEAD'], dir);
    }
  }
}

const done = await Promise.all(SITES.map((s, i) => (i === 0 ? publish(s).finally(() => siteReady()) : publish(s))));
for (const l of done) console.log(l);
console.log(`сайт: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
if (source) console.log(await source);
console.log(`всего: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
