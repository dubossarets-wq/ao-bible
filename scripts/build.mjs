// Сборка двух вариантов из одного кода:
//   dist/artifact/ — страница для Claude Artifact (всё инлайн, без <html>/<head>: их добавляет платформа)
//   dist/pwa/      — устанавливаемое веб-приложение для iPhone/Android: манифест, иконки, service worker
// Модули (public/modules) копируются в оба варианта и загружаются относительным путём.
import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile, rm, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyBookNames } from './book-names.mjs';
import { buildDictIndex } from './dict-index.mjs';
// Текст страницы политики конфиденциальности (privacy.html)
const PRIVACY_HTML = "<!doctype html><html lang=\"ru\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>Колос — Политика конфиденциальности / Privacy Policy</title>\n<style>body{font:16px/1.55 -apple-system,Segoe UI,Roboto,sans-serif;max-width:720px;margin:0 auto;padding:24px 16px;color:#1d1c1a;background:#f6f5f2}h1{font-size:1.5rem}h2{font-size:1.15rem;margin-top:2em}li{margin:.3em 0}@media(prefers-color-scheme:dark){body{background:#161617;color:#dedbd4}a{color:#d9a35c}}</style></head><body>\n<h1>Колос — Политика конфиденциальности</h1>\n<p><b>Коротко: приложение ничего о вас не собирает.</b></p>\n<ul>\n<li>Нет регистрации, рекламы, счётчиков посещений и аналитики. Мы не получаем ваши данные и никому их не передаём.</li>\n<li>Закладки, заметки, выделения, проповеди, планы чтения и настройки хранятся только на вашем устройстве. Их можно сохранить в файл: Настройки → «Мои данные».</li>\n<li>Чтобы показать текст и материалы, приложение загружает файлы с нескольких сайтов. Как и при открытии любого сайта, они видят адрес подключения (IP) и тип браузера: GitHub Pages и Cloudflare (приложение и модули — адреса dubossarets-wq.github.io и aobible.app), archive.org (записи чтения), Wikimedia Commons (иллюстрации), Google Fonts (шрифты), OpenFreeMap, EOX (спутник) и jsDelivr (карты — только когда вы открываете карту). У каждого из этих сайтов своя политика конфиденциальности.</li>\n<li>Переводы из раздела «Переводы по сети» (только если вы их добавили) приходят из API.Bible через aobible.app. На сайте показ главы такого перевода отмечается в учёте использования API.Bible (FUMS) — этого требуют правообладатели: передаётся случайный номер устройства и сеанса, без личных данных. В приложении из Google Play такого учёта нет.</li>\n<li>Доступ к микрофону, камере, контактам и местоположению приложению не нужен и не запрашивается.</li>\n<li>Приложение бесплатное и некоммерческое, предназначено для всех возрастов.</li>\n</ul>\n<p>Вопросы и предложения: <a href=\"mailto:dubossarets@gmail.com\">dubossarets@gmail.com</a> или в Telegram — <a href=\"https://t.me/bystreetsky\">t.me/bystreetsky</a>.</p>\n<h2>Колос — Privacy Policy</h2>\n<p><b>In short: the app does not collect any information about you.</b></p>\n<ul>\n<li>No accounts, no ads, no analytics or tracking. We do not receive your data and do not share it with anyone.</li>\n<li>Bookmarks, notes, highlights, sermons, reading plans and settings are stored only on your device. You can save them to a file: Settings → “My data”.</li>\n<li>To show texts and materials the app downloads files from several websites, which — as with any website — see your IP address and browser type: GitHub Pages and Cloudflare (the app and modules — dubossarets-wq.github.io and aobible.app), archive.org (audio readings), Wikimedia Commons (illustrations), Google Fonts (fonts), OpenFreeMap, EOX (satellite) and jsDelivr (maps, only when you open a map). Each has its own privacy policy.</li>\n<li>Translations from “Online translations” (only if you add them) come from API.Bible via aobible.app. On the website each displayed chapter of such a translation is counted by API.Bible’s usage reporting (FUMS), as the copyright holders require: a random device and session ID is sent, with no personal data. The Google Play app does no such reporting.</li>\n<li>The app does not need or request access to the microphone, camera, contacts or location.</li>\n<li>The app is free and non-commercial, suitable for all ages.</li>\n</ul>\n<p>Questions and suggestions: <a href=\"mailto:dubossarets@gmail.com\">dubossarets@gmail.com</a> or on Telegram — <a href=\"https://t.me/bystreetsky\">t.me/bystreetsky</a>.</p>\n</body></html>\n";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dev = process.argv.includes('--dev');
// Канал: основное приложение или тестовое (AOB_CHANNEL=staging) — своё имя, иконка, папка и данные
const STAGING = process.env.AOB_CHANNEL === 'staging';
const CHANNEL = STAGING ? 'staging' : 'prod';
const APP_NAME = STAGING ? 'Колос Тест' : 'Колос';
const SHORT_NAME = STAGING ? 'Колос Тест' : 'Колос';
const VERSION = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version;
// Метка сборки: приложение сравнивает её с version.json на сервере, чтобы показать «есть обновление»
// Метка сборки = дата и время по UTC (20261013-181500); по ней же называется папка версии versions/<метка>/
const BUILT_AT = new Date();
const BUILD = BUILT_AT.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

async function bundle(pwa, native = false) {
  const res = await build({
    entryPoints: [path.join(root, 'src/main.jsx')],
    bundle: true,
    minify: !dev,
    write: false,
    outdir: 'out',
    format: 'iife',
    target: ['es2020', 'safari15'],
    jsx: 'automatic',
    loader: { '.json': 'json' },
    define: { 'process.env.NODE_ENV': '"production"', __PWA__: String(pwa), __NATIVE__: String(native), __BUILD__: JSON.stringify(BUILD), __CHANNEL__: JSON.stringify(CHANNEL) },
    legalComments: 'none',
    // Сайту плагины Capacitor не нужны — вместо них пустая заглушка (минус ~30 КБ)
    alias: native ? {} : Object.fromEntries(['@capacitor/core', '@capacitor/share', '@capacitor/clipboard', '@capacitor/filesystem', '@capacitor/local-notifications', '@capawesome/capacitor-app-update', '@capgo/capacitor-media-session'].map((m) => [m, path.join(root, 'src/core/native-stub.js')])),
  });
  const js = res.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
  const css = res.outputFiles.find((f) => f.path.endsWith('.css')).text;
  return { js, css };
}

const FONTS =
  '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  // Не блокирует показ: шрифты нужны только ивриту и греческому (текст — системным шрифтом); crossorigin — чтобы
  // service worker мог сохранить их и без сети (непрозрачный ответ он не кэширует)
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+Hebrew:wght@400;600&family=Noto+Serif:wght@400;600&display=swap" media="print" onload="this.media=\'all\'" crossorigin>';


// Публикуем только модули из каталога (и их файлы карт): заготовки и непроверенные модули на сайт не попадают
// Одобренные модули — scripts/approved-modules.json (добавлять туда после проверки лицензии и данных)
const approved = new Set(JSON.parse(await readFile(path.join(root, 'scripts/approved-modules.json'), 'utf8')).ids);
// Родные названия книг и «Глава» — в сами модули переводов (приложение показывает их над текстом), см. book-names.mjs
console.log(`book-names: изменено модулей ${await applyBookNames(path.join(root, 'public/modules'))}`);
const fullCatalog = JSON.parse(await readFile(path.join(root, 'public/modules/catalog.json'), 'utf8'));
const catalogIds = new Set(fullCatalog.modules.map((m) => m.id).filter((id) => approved.has(id)));
// Дата появления модуля в каталоге (scripts/module-added.json; новым одобренным — сегодняшняя): приложение по ней
// отмечает недавно добавленные модули меткой «Новый»
const addedPath = path.join(root, 'scripts/module-added.json');
const added = JSON.parse(await readFile(addedPath, 'utf8').catch(() => '{}'));
const today = new Date().toISOString().slice(0, 10);
let addedChanged = false;
for (const id of catalogIds) if (!added[id]) (added[id] = today), (addedChanged = true);
if (addedChanged) await writeFile(addedPath, JSON.stringify(Object.fromEntries(Object.entries(added).sort()), null, 1) + '\n');
// Что в переводе (scope: 'ot' — Ветхий Завет, 'nt' — Новый, 'dc' — неканонические книги): по нему окно выбора перевода
// отбирает и ещё не скачанные переводы. Считается по книгам файла модуля; файлы большие, поэтому ответ хранится
// в scripts/module-scope.json и пересчитывается, только когда файл изменился (размер или время)
const BOOK_KIND = new Map(JSON.parse(await readFile(path.join(root, 'src/core/books.json'), 'utf8')).map((b) => [b.id, b.dc ? 'dc' : b.t === 'NT' ? 'nt' : 'ot']));
const scopePath = path.join(root, 'scripts/module-scope.json');
const scopes = JSON.parse(await readFile(scopePath, 'utf8').catch(() => '{}'));
let scopeChanged = false;
for (const m of fullCatalog.modules) {
  if (m.type !== 'bible' || !catalogIds.has(m.id) || m.unavailable) continue;
  const file = path.join(root, 'public/modules', m.url || `${m.id}.json`);
  const st = await stat(file).catch(() => null);
  if (!st) continue;
  const stamp = `${st.size}:${Math.round(st.mtimeMs)}`;
  if (scopes[m.id]?.stamp === stamp) continue;
  const kinds = new Set((JSON.parse(await readFile(file, 'utf8')).books || []).map((b) => BOOK_KIND.get(b.id) || 'dc'));
  scopes[m.id] = { stamp, scope: ['ot', 'nt', 'dc'].filter((k) => kinds.has(k)) };
  scopeChanged = true;
}
if (scopeChanged) await writeFile(scopePath, JSON.stringify(Object.fromEntries(Object.entries(scopes).sort()), null, 1) + '\n');
// Переводы API.Bible (читаются по сети через aobible.app/bapi): строки — из scripts/apibible-catalog.json
// (собирает scripts/apibible-catalog.mjs), книги каждого — отдельным файлом modules/api/<id>.json, он нужен при «Добавить»
const apiCatalog = JSON.parse(await readFile(path.join(root, 'scripts/apibible-catalog.json'), 'utf8').catch(() => '{"modules":[]}')).modules;
// Переводы bible.helloao.org (свободное зеркало eBible.org): скачиваются целиком с их сайта — scripts/helloao-catalog.json
// (собирает scripts/helloao-catalog.mjs). Те же тексты в API.Bible (apiDup) по сети не предлагаем
const hao = JSON.parse(await readFile(path.join(root, 'scripts/helloao-catalog.json'), 'utf8').catch(() => '{"modules":[],"apiDup":[]}'));
const apiDup = new Set(hao.apiDup);
// Из API.Bible по сети предлагаются только английские и русские переводы (решение владельца 03.12.2026)
const API_LANGS = new Set(['en', 'ru']);
const apiRows = apiCatalog.filter((m) => !apiDup.has(m.id) && API_LANGS.has(m.language)).map(({ books, ...m }) => ({ ...m, url: `api/${m.online.api}.json` }));
// Из bible.helloao.org — только распространённые языки (решение владельца 04.12.2026): переводы на языки малых народов
// не предлагаем. Языки интерфейса, языки оригиналов и крупные языки; уже установленные у людей модули не трогаются
const HAO_LANGS = new Set(['ru', 'uk', 'be', 'bg', 'sr', 'cs', 'de', 'en', 'es', 'fr', 'hi', 'hy', 'id', 'it', 'ja', 'ka', 'ko', 'pl', 'pt', 'ro', 'sw', 'zh',
  'he', 'grc', 'el', 'la', 'cu', 'ar', 'bn', 'fa', 'tr', 'ur', 'vi', 'th', 'ta', 'te', 'tl', 'tg', 'az', 'kk', 'uz', 'ky',
  'nl', 'hu', 'sv', 'da', 'nb', 'fi', 'sk', 'hr', 'lt', 'lv', 'ekk', 'sq']);
const haoRows = hao.modules.filter((m) => HAO_LANGS.has(m.language));
// Переводы API.Bible и bible.helloao.org — отдельным каталогом (modules/catalog-more.json): его читают только новые
// версии приложения. Старые (сборка из Google Play, закэшированный сайт) не умеют их ставить — в общем каталоге
// они бы скачивались сломанными
// Названия языков модулей на каждом языке интерфейса (modules/lang-names.json): у сайта есть Intl в браузере,
// приложению на Flutter таблица нужна готовой. Чего ICU не знает (редкие языки helloao) — по-английски из каталога
const UI_LANGS = (await readdir(path.join(root, 'src/i18n'))).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).concat('ru');
const langNames = {};
for (const m of [...fullCatalog.modules, ...apiRows, ...haoRows]) {
  const code = m.language;
  if (!code || langNames[code]) continue;
  const names = {};
  for (const l of UI_LANGS) {
    let n = null;
    try {
      n = new Intl.DisplayNames([l], { type: 'language' }).of(code);
    } catch {}
    if (n && n !== code) names[l] = n[0].toLocaleUpperCase(l) + n.slice(1);
  }
  if (!names.en && m.languageEnglish) names.en = m.languageEnglish;
  if (Object.keys(names).length) langNames[code] = names;
}
const moreCatalog = JSON.stringify({ format: 'aob-catalog', formatVersion: 1, modules: [...apiRows, ...haoRows] }, null, 1);
const publishedCatalog = (dropGz) => JSON.stringify({ ...fullCatalog, modules: [...fullCatalog.modules.filter((m) => catalogIds.has(m.id)).map((m1) => {
  const m0 = scopes[m1.id] && m1.type === 'bible' ? { ...m1, scope: scopes[m1.id].scope } : m1;
  const m = added[m0.id] ? { ...m0, added: added[m0.id] } : m0;
  if (!dropGz) return m;
  const { urlGz, sizeGz, ...rest } = m;
  return rest;
})] }, null, 1);
// dereference в cp ниже: если public/modules — ссылка (копия проекта для срочных исправлений), копируются файлы, а не ссылка
const isPublished = (src) => {
  const rel = path.relative(path.join(root, 'public/modules'), src).split(path.sep);
  if (rel.length === 1 && rel[0] === '') return true;
  if (rel[0] === 'catalog.json') return true;
  if (rel[0] === 'maps') return rel.length === 1 || catalogIds.has(rel[1]);
  return catalogIds.has(rel[0].replace(/\.json(\.gz)?$/, ''));
};
const out = path.join(root, 'dist');

// Словари языков интерфейса — отдельными файлами i18n/<код>.json: приложение грузит только выбранный язык
async function copyDicts(dir) {
  const src = path.join(root, 'src/i18n');
  await mkdir(path.join(dir, 'i18n'), { recursive: true });
  for (const f of (await readdir(src)).filter((f) => f.endsWith('.json'))) {
    await writeFile(path.join(dir, 'i18n', f), JSON.stringify(JSON.parse(await readFile(path.join(src, f), 'utf8'))));
  }
}
const PWA_DIR = STAGING ? 'pwa-staging' : 'pwa';
await rm(path.join(out, PWA_DIR), { recursive: true, force: true });
await rm(path.join(out, 'artifact'), { recursive: true, force: true });

// --- Artifact (Claude) — больше не публикуется; собрать можно явно: AOB_ARTIFACT=1 ---
if (process.env.AOB_ARTIFACT === '1' && !STAGING) {
  const { js, css } = await bundle(false);
  const dir = path.join(out, 'artifact');
  await mkdir(dir, { recursive: true });
  const html = `<title>Колос</title>
<meta name="theme-color" content="#38363a">
${FONTS}
<style>${css}</style>
<div id="root"></div>
<script>${js}</script>
`;
  await writeFile(path.join(dir, 'index.html'), html);
  // Хостинг артефактов не отдаёт .gz — публикуем только .json и убираем gz-ссылки из каталога
  await cp(path.join(root, 'public/modules'), path.join(dir, 'modules'), { recursive: true, dereference: true, filter: (src) => !src.endsWith('.gz') && isPublished(src) });
  await writeFile(path.join(dir, 'modules/catalog.json'), publishedCatalog(true));
  await copyDicts(dir);
  console.log(`artifact: index.html ${(html.length / 1024).toFixed(0)} КБ`);
}

// --- PWA ---
{
  const { js, css } = await bundle(true);
  const dir = path.join(out, PWA_DIR);
  await mkdir(dir, { recursive: true });
  const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<title>${APP_NAME}</title>
<meta name="description" content="Чтение и изучение Библии: переводы, словари Стронга, параллельные места, две панели.">
<meta name="theme-color" content="#38363a">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<!-- Прозрачная строка состояния: тёмная верхняя панель уходит под часы, без чёрной полосы.
     Под часами — сплошной цвет панели (html и body::before), так что размытие iOS с ним сливается. -->
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="${SHORT_NAME}">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/icon-64.png" type="image/png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
${FONTS}
<style>html:root{--sat:env(safe-area-inset-top,0px)}html,body{height:100%}/* iOS: приложение прибито ко всем краям экрана, текст доходит до нижнего края */html:root .app{position:fixed;inset:0;height:auto}/* iOS 26 размывает верх экрана: под строкой состояния — сплошной цвет верхней панели, размытие сливается с ним */html:root,html:root body{background:var(--bar)}html:root body::before{content:"";position:fixed;left:0;right:0;top:0;height:calc(env(safe-area-inset-top,0px) + 2px);background:var(--bar);z-index:100;pointer-events:none}</style>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script>${js}</script>
</body>
</html>
`;
  await writeFile(path.join(dir, 'index.html'), html);
  await cp(path.join(root, 'public/modules'), path.join(dir, 'modules'), { recursive: true, dereference: true, filter: isPublished });
  await writeFile(path.join(dir, 'modules/catalog.json'), publishedCatalog(false));
  await writeFile(path.join(dir, 'modules/catalog-more.json'), moreCatalog);
  await writeFile(path.join(dir, 'modules/lang-names.json'), JSON.stringify(langNames));
  // словари по частям: статьи из ещё не скачанных словарей (поиск в приложении)
  const di = await buildDictIndex(fullCatalog.modules.filter((m) => catalogIds.has(m.id)), path.join(root, 'public/modules'), path.join(dir, 'modules/dict-idx'));
  console.log(`dict-idx: словарей ${di.dicts}, частей ${di.files}`);
  await mkdir(path.join(dir, 'modules/api'), { recursive: true });
  for (const m of apiCatalog.filter((x) => !apiDup.has(x.id) && API_LANGS.has(x.language))) await writeFile(path.join(dir, `modules/api/${m.online.api}.json`), JSON.stringify({ books: m.books }));
  await copyDicts(dir);
  // Планы чтения (готовые) — рядом с приложением
  if (existsSync(path.join(root, 'public/plans'))) await cp(path.join(root, 'public/plans'), path.join(dir, 'plans'), { recursive: true });
  // Фоны для картинок со стихом (фото в общественном достоянии / CC0)
  if (existsSync(path.join(root, 'public/images'))) await cp(path.join(root, 'public/images'), path.join(dir, 'images'), { recursive: true });
  const iconsSrc = path.join(root, STAGING && existsSync(path.join(root, 'public/icons-staging')) ? 'public/icons-staging' : 'public/icons');
  if (existsSync(iconsSrc)) await cp(iconsSrc, path.join(dir, 'icons'), { recursive: true });
  await writeFile(
    path.join(dir, 'manifest.webmanifest'),
    JSON.stringify(
      {
        name: APP_NAME,
        short_name: SHORT_NAME,
        description: 'Чтение и изучение Библии: переводы, словари Стронга, параллельные места',
        lang: 'ru',
        start_url: './',
        scope: './',
        display: 'standalone',
        // orientation не задаём: с 'any' Android поворачивает установленное приложение по датчику,
        // даже когда автоповорот в телефоне выключен; без поля — как в системе
        background_color: '#f6f5f2',
        theme_color: '#38363a',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      null,
      2
    )
  );
  // Service worker: оболочка приложения кэшируется при установке; модули — при первом скачивании
  // (gz-версии, которые и загружает приложение). Тексты уже лежат в IndexedDB, так что офлайн работает.
  // Без сети должно работать всё, кроме загрузки модулей: планы чтения и фотографии (для картинок со стихом,
  // обложек планов и фона) кладём в кэш сразу при установке
  const ownFiles = async (sub, re) => (await readdir(path.join(out, PWA_DIR, sub)).catch(() => [])).filter((f) => re.test(f)).map((f) => `${sub}/${f}`);
  const shell = [
    './', 'index.html', 'manifest.webmanifest', 'modules/catalog.json', 'icons/icon-64.png', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
    ...(await ownFiles('plans', /\.json$/)),
    ...(await ownFiles('images/verse-bg', /\.(json|jpg)$/)),
  ];
  await writeFile(path.join(dir, 'version.json'), JSON.stringify({ version: VERSION, build: BUILD, date: BUILT_AT.toISOString() }));
  // Политика конфиденциальности отдельной страницей (ссылка для App Store и Google Play): privacy.html
  await writeFile(path.join(dir, 'privacy.html'), PRIVACY_HTML);
  // Имя кэша оболочки — со своим префиксом канала: тест и основное приложение живут на одном домене
  const shellPrefix = STAGING ? 'aobs-shell-' : 'aob-shell-';
  // Просмотренные иллюстрации (upload.wikimedia.org) — в отдельном кэше, не больше ILLUS_MAX последних:
  // открываются без сети и не стираются обновлениями
  const sw = `const CACHE = '${shellPrefix}${BUILD}';
const PREFIX = '${shellPrefix}';
const ILLUS = '${STAGING ? 'aobs-illus' : 'aob-illus'}';
const ILLUS_MAX = 120;
const SHELL = ${JSON.stringify(shell)};
self.addEventListener('install', (e) => {
  // './' и 'index.html' — одна страница: качаем один раз и кладём под оба адреса
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.filter((u) => u !== './')).then(() => c.match('index.html')).then((r) => r && c.put(new URL('./', self.registration.scope).href, r))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // Удаляем только свои прежние оболочки (и старые имена без префикса); скачанные аудиокниги (*-audio-*) не трогаем
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && (k.startsWith(PREFIX) || /^aob-\\d{8}-\\d{6}$/.test(k))).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Каталог и страница: сначала сеть (чтобы видеть обновления), при офлайне — кэш
  // version.json — всегда из сети (по нему приложение узнаёт об обновлении)
  if (url.pathname.endsWith('version.json')) return;
  // Манифест — тоже сначала из сети: по нему Android обновляет установленное приложение (например, поворот экрана)
  // Страница и каталог: сначала сеть мимо HTTP-кэша (GitHub Pages кэширует на 10 минут), при офлайне — кэш
  if (url.origin === location.origin && (url.pathname.endsWith('/') || url.pathname.endsWith('.html') || url.pathname.endsWith('catalog.json') || url.pathname.endsWith('catalog-more.json') || url.pathname.endsWith('manifest.webmanifest'))) {
    // Сеть не ответила за 2,5 с (слабая связь, «сеть есть, а ответа нет») — показываем сохранённое, а свежее докачается
    // в кэш к следующему запуску. Переход «Обновить приложение» (?v=…) ждёт сеть: там нужна именно новая версия.
    const net = fetch(e.request, { cache: 'no-store' }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; });
    const cached = () => caches.match(e.request, { ignoreSearch: true });
    if (url.searchParams.has('v')) return void e.respondWith(net.catch(cached));
    e.waitUntil(net.catch(() => {}));
    e.respondWith(new Promise((resolve) => {
      let done = false;
      const finish = (r) => r && !done && ((done = true), resolve(r));
      const timer = setTimeout(() => cached().then(finish), 2500);
      net.then((r) => (clearTimeout(timer), finish(r))).catch(() => cached().then((h) => (finish(h), !done && finish(Response.error()))));
    }));
    return;
  }
  // Иллюстрации: из кэша, иначе из сети с сохранением; самые старые вытесняются
  if (url.host === 'upload.wikimedia.org') {
    e.respondWith(caches.open(ILLUS).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.ok && r.type !== 'opaque') c.put(e.request, r.clone()).then(() => c.keys()).then((keys) => Promise.all(keys.slice(0, Math.max(0, keys.length - ILLUS_MAX)).map((k) => c.delete(k))));
      return r;
    }))));
    return;
  }
  // Модули — только из сети: приложение само хранит их в IndexedDB, второй копии в кэше не нужно
  if (url.origin === location.origin && url.pathname.includes('/modules/')) return;
  // Остальное (иконки, шрифты, планы, фотографии) — из кэша, иначе из сети с сохранением
  if (url.origin === location.origin || url.host.endsWith('gstatic.com') || url.host.endsWith('googleapis.com') || url.host === 'cdn.jsdelivr.net') {
    // У Google Fonts разные шрифты — один адрес с разными параметрами, поэтому для них параметры учитываем
    e.respondWith(caches.match(e.request, { ignoreSearch: url.origin === location.origin }).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    })));
  }
});
`;
  await writeFile(path.join(dir, 'sw.js'), sw);
  console.log(`${PWA_DIR} (${CHANNEL}): index.html ${(html.length / 1024).toFixed(0)} КБ`);
}

// --- Приложение для Google Play (Capacitor): AOB_APP=1 — та же основная сборка, упакованная внутрь приложения.
// Без service worker и обновлений сайта (приложение обновляется через Play); модули скачиваются с aobible.app,
// поэтому папки modules внутри нет. Картинки, планы, словари интерфейса и значки — внутри.
if (process.env.AOB_APP === '1' && !STAGING) {
  const { js } = await bundle(false, true);
  const dir = path.join(out, 'app');
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const pwaHtml = await readFile(path.join(out, PWA_DIR, 'index.html'), 'utf8');
  const start = pwaHtml.indexOf('<script>', pwaHtml.indexOf('<div id="root"></div>')); // строка «<script>» бывает и внутри кода
  const end = pwaHtml.indexOf('</script>', start);
  const html = (pwaHtml.slice(0, start) + '<script>' + js + pwaHtml.slice(end)).replace(/<link rel="manifest"[^>]*>\s*/, '');
  await writeFile(path.join(dir, 'index.html'), html);
  for (const sub of ['i18n', 'icons', 'images', 'plans']) await cp(path.join(out, PWA_DIR, sub), path.join(dir, sub), { recursive: true });
  await cp(path.join(out, PWA_DIR, 'privacy.html'), path.join(dir, 'privacy.html'));
  console.log(`app (Google Play): index.html ${(html.length / 1024).toFixed(0)} КБ`);
}

let total = 0;
for (const f of await readdir(path.join(out, PWA_DIR, 'modules'))) {
  const st = await stat(path.join(out, PWA_DIR, 'modules', f));
  if (st.isFile()) total += st.size;
}
console.log(`modules: ${(total / 1048576).toFixed(1)} МБ`);
