// Smoke test: add photos, edit, reorder, check the preview, export a PDF, reload.
// Fails on any page error. Run with `npm test`. The three parts at the bottom run side by side.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { access, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serve = () => createServer(async (req, res) => {
  const rel = new URL(req.url, 'http://x').pathname;
  const file = path.join(root, decodeURIComponent(rel === '/' ? '/index.html' : rel));
  try {
    if (!file.startsWith(root)) throw new Error('outside root');
    const body = await readFile(file);
    const type = { '.html': 'text/html', '.js': 'text/javascript' }[path.extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const server = serve();
const address = (s) => `http://localhost:${s.address().port}/`;

const errors = [];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const settings = async (page, dlg, fn) => { // open a settings window, fill it in, close it
  await page.click(`[data-open=${dlg}]`);
  await fn();
  await page.click(`#${dlg} [data-close]`);
};
const check = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); console.log('ok -', msg); };

// Serve the CDN libraries from node_modules (same pinned versions), so the test needs no network.
const libs = {
  'jspdf.umd.min.js': 'node_modules/jspdf/dist/jspdf.umd.min.js',
  'Sortable.min.js': 'node_modules/sortablejs/Sortable.min.js',
  'lite.umd.js': 'node_modules/exifr/dist/lite.umd.js',
  'heic-to.js': 'node_modules/heic-to/dist/iife/heic-to.js',
};
// Each call is a new browser with nothing stored, like a different device.
const newDevice = async (serviceWorkers = 'block', host = server) => {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, serviceWorkers });
  await context.route(/^https:\/\/(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)\//, async (route) => {
    const local = libs[route.request().url().split('/').pop()];
    if (!local) return route.abort();
    route.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: await readFile(path.join(root, local)) });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(address(host));
  await page.waitForFunction(() => window.jspdf && window.Sortable);
  return page;
};
const soon = async (fn) => { // true once fn() is, however slow the machine; false after 10 seconds
  for (let i = 0; i < 100; i++) { if (await fn()) return true; await new Promise((r) => { setTimeout(r, 100); }); }
  return false;
};
const fixture = (name) => path.join(root, 'tests/fixtures', name);

async function basics() {
  const page = await newDevice();

  // Make three test JPEGs (one landscape, one portrait, one square) in the browser.
  const images = await page.evaluate(async () => {
    const make = async (w, h, color, label) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff'; x.font = '80px sans-serif'; x.fillText(label, 40, 120);
      const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      return [...new Uint8Array(await b.arrayBuffer())];
    };
    return [await make(1600, 1000, '#c33', 'B'), await make(900, 1400, '#36c', 'A'), await make(1000, 1000, '#393', 'C')];
  });
  await page.setInputFiles('#files', [
    { name: 'b.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(images[0]) },
    { name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(images[1]) },
    { name: 'c.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(images[2]) },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 3);
  check(true, 'three photos added');

  await page.click('#sortName');
  const names = await page.$$eval('#list .fname', (els) => els.map((e) => e.textContent));
  check(names.join() === 'a.jpg,b.jpg,c.jpg', 'sort by name');

  await page.click('#list .item:nth-child(3) [data-act=up]');
  const moved = await page.$$eval('#list .fname', (els) => els.map((e) => e.textContent));
  check(moved.join() === 'a.jpg,c.jpg,b.jpg', 'move up');

  await page.fill('#list .item:nth-child(1) textarea', 'North elevation, looking south. Cracking visible at the window head.');
  await settings(page, 'projectDlg', async () => {
    await page.fill('[data-key=title]', 'Site Visit');
    await page.fill('[data-key=project]', 'Test Project');
  });
  await settings(page, 'layoutDlg', () => page.selectOption('[data-key=perPage]', '2'));
  await page.waitForTimeout(300);
  check(await page.locator('#pages .page').count() === 2, 'two pages at 2 per page');
  check((await page.textContent('#pages .page')).includes('North elevation'), 'caption in preview');

  // Logo goes in the top-left corner, with the title to its right.
  const logo = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 100;
    c.getContext('2d').fillRect(0, 0, 300, 100);
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  await page.setInputFiles('#logoInput', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(logo) });
  await page.waitForSelector('#pages .pg-logo');
  const [logoBox, titleBox, pageBox] = await Promise.all(['#pages .pg-logo', '#pages .pg-title', '#pages .page'].map((sel) => page.locator(sel).first().boundingBox()));
  check(logoBox.x - pageBox.x < pageBox.width * 0.1 && titleBox.x >= logoBox.x + logoBox.width, 'logo top left, title after it');
  await settings(page, 'layoutDlg', () => page.locator('[data-key=logoScale]').fill('35'));
  await page.waitForTimeout(300);
  const small = await page.locator('#pages .pg-logo').first().boundingBox();
  check(small.width < logoBox.width * 0.6, 'logo size slider shrinks the logo');

  // Every theme draws a header and footer in the preview, and exports.
  for (const theme of ['banded', 'titleblock', 'minimal', 'accentline', 'centered', 'corporate', 'outlined', 'classic']) {
    await settings(page, 'layoutDlg', () => page.selectOption('[data-key=theme]', theme));
    await page.waitForTimeout(250);
    const text = await page.textContent('#pages .page');
    check(text.includes('Site Visit') && text.includes('Page 1 of 2'), `${theme} theme shows header and footer`);
    if (theme === 'titleblock') {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
      check(((await readFile(await d.path())).toString('latin1').match(/\/Type \/Page\b/g) || []).length === 2, 'title block theme exports');
    }
  }

  // Unticking "Include in report" leaves a photo out of the preview and renumbers the rest.
  await page.uncheck('#list .item:nth-child(2) [data-include]');
  await page.waitForTimeout(300);
  check(await page.locator('#pages .page').count() === 1, 'excluded photo leaves the preview');
  check(await page.textContent('#list .item:nth-child(2) .num') === 'Not in report'
    && await page.textContent('#list .item:nth-child(3) .num') === 'Photo 2', 'excluded photo is unnumbered, the rest renumber');
  const [partial] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  check((((await readFile(await partial.path())).toString('latin1')).match(/\/Type \/Page\b/g) || []).length === 1, 'pdf leaves out the excluded photo');
  await page.check('#list .item:nth-child(2) [data-include]');
  await page.waitForTimeout(300);
  check(await page.locator('#pages .page').count() === 2, 'ticking it again puts it back');

  // Photo index: ticking the box adds an index page at the front; unticking removes it.
  await settings(page, 'layoutDlg', () => page.check('[data-key=includeIndex]'));
  await page.waitForTimeout(300);
  check(await page.locator('#pages .page').count() === 3, 'index adds a page');
  const idx = await page.textContent('#pages .page');
  check(idx.includes('Photo Index') && idx.includes('North elevation') && idx.includes('Page 1 of 3'), 'index page is first and lists captions');
  const [withIndex] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const pdfIdx = await readFile(await withIndex.path());
  check((pdfIdx.toString('latin1').match(/\/Type \/Page\b/g) || []).length === 3, 'pdf with index has three pages');
  await settings(page, 'layoutDlg', () => page.uncheck('[data-key=includeIndex]'));
  await page.waitForTimeout(300);
  check(await page.locator('#pages .page').count() === 2, 'unticking removes the index');

  // Markup: draw an arrow and a text label on photo 1, undo, redraw, keep it through a rotate.
  const thumbBefore = await page.getAttribute('#list .item:nth-child(1) .thumb', 'src');
  await page.click('#list .item:nth-child(1) [data-act=markup]');
  await page.waitForSelector('#markupDlg[open]');
  const box = await page.locator('#mkCanvas').boundingBox();
  const drag = async (x1, y1, x2, y2) => {
    await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps: 5 });
    await page.mouse.up();
  };
  await drag(0.2, 0.2, 0.6, 0.6);
  await page.click('[data-tool=ellipse]');
  await drag(0.5, 0.5, 0.8, 0.8);
  await page.click('#mkUndo');
  await page.click('[data-tool=text]');
  page.once('dialog', (d) => d.accept('Crack'));
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.8);
  await page.click('#mkDone');
  await page.waitForFunction(() => state.photos[0].markedId && blobs.has(state.photos[0].markedId));
  check((await page.evaluate(() => state.photos[0].marks.map((m) => m.type).join())) === 'arrow,text', 'markup saved (arrow and text; undo removed the circle)');
  check(await page.getAttribute('#list .item:nth-child(1) .thumb', 'src') !== thumbBefore, 'thumbnail shows the markup');
  const before = await page.evaluate(() => state.photos[0].marks[0].pts[0].join());
  await page.click('#list .item:nth-child(1) [data-act=rotate]');
  await page.waitForFunction((b) => state.photos[0].marks[0].pts[0].join() !== b && blobs.has(state.photos[0].markedId), before);
  check(await page.evaluate(() => state.photos[0].w > state.photos[0].h && !!state.photos[0].markedId), 'markup kept and turned when the photo is rotated');

  await page.click('#list .item:nth-child(2) [data-act=rotate]');
  await page.waitForTimeout(300);

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const pdf = await readFile(await download.path());
  check(download.suggestedFilename() === 'Site Visit.pdf', 'pdf file name');
  check(pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 5000, `pdf written (${pdf.length} bytes)`);
  check((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length === 2, 'pdf has two pages');

  // Smallest photo quality makes a smaller PDF.
  await settings(page, 'layoutDlg', () => page.selectOption('[data-key=pdfQuality]', 'small'));
  const [smallPdf] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const smallBytes = await readFile(await smallPdf.path());
  check(smallBytes.length < pdf.length, `smallest quality makes a smaller pdf (${smallBytes.length} < ${pdf.length} bytes)`);
  await settings(page, 'layoutDlg', () => page.selectOption('[data-key=pdfQuality]', 'full'));

  await page.waitForTimeout(500); // let the debounced save land
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 3);
  check(await page.inputValue('[data-key=title]') === 'Site Visit', 'settings restored after reload');
  check((await page.inputValue('#list .item:nth-child(1) textarea')).startsWith('North'), 'captions restored after reload');

  // Reports: start a new one, then go back to the first.
  await page.click('#reportsBtn');
  await page.click('#newReport');
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 0);
  check(await page.inputValue('[data-key=title]') === 'Photo Log', 'new report starts empty');
  check(await page.locator('#pages .pg-logo').count() === 1, 'new report keeps the logo');
  await settings(page, 'projectDlg', () => page.fill('[data-key=title]', 'Second Visit'));
  await page.click('#reportsBtn');
  await page.waitForSelector('#reports[open]');
  check(await page.locator('#reportList .report').count() === 2, 'two reports listed');
  await page.click('#reportList .report:has-text("Site Visit") [data-act=open] >> nth=0');
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 3);
  check((await page.inputValue('#list .item:nth-child(1) textarea')).startsWith('North'), 'first report reopened with captions');

  // Export a report file, then import it: first keeping both, then replacing the copy.
  await page.click('#reportsBtn');
  await page.waitForSelector('#reports[open]');
  const [exported] = await Promise.all([page.waitForEvent('download'), page.click('#exportReport')]);
  check(exported.suggestedFilename() === 'Site Visit.photosheet.json', 'report file exported');
  const reportFile = await exported.path();
  page.once('dialog', (d) => d.dismiss());
  await page.setInputFiles('#importInput', reportFile);
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 3 && !document.querySelector('#reports').open);
  await page.click('#reportsBtn');
  await page.waitForSelector('#reports[open]');
  check(await page.locator('#reportList .report').count() === 3, 'import keeps both when asked');
  page.once('dialog', (d) => d.accept());
  await page.setInputFiles('#importInput', reportFile);
  await page.waitForFunction(() => !document.querySelector('#reports').open);
  await page.click('#reportsBtn');
  await page.waitForSelector('#reports[open]');
  check(await page.locator('#reportList .report').count() === 3, 'import replaces the existing copy');
  check((await page.inputValue('#list .item:nth-child(1) textarea')).startsWith('North'), 'imported report has its captions');
  check(await page.evaluate(() => !!(state.photos[0].markedId && blobs.has(state.photos[0].markedId) && state.photos[0].marks.length === 2)), 'imported report keeps the markup');
  page.once('dialog', (d) => d.accept());
  await page.click('#reportList .report:has-text("Second Visit") [data-act=delete]');
  await page.waitForFunction(() => document.querySelectorAll('#reportList .report').length === 2);
  check(true, 'report deleted');
  await page.click('#closeReports');

  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 3);
  check(await page.textContent('#currentName') === 'Site Visit', 'last open report reopens after reload');

  // Sharing with a colleague: their details never leak into your reports.
  check(await page.evaluate(async () => { const ids = (await reportIndex()).map((r) => r.shareId); return new Set(ids).size === ids.length; }),
    'a report kept alongside yours gets its own identity');
  await page.evaluate(async () => { Object.assign(state.settings, { preparedBy: 'Me', footer: 'My Co' }); await flushSave(); });
  const original = JSON.parse(await readFile(reportFile, 'utf8'));
  const writeReport = async (name, shareId, settings) => {
    const f = path.join(os.tmpdir(), name);
    await writeFile(f, JSON.stringify({ ...original, report: { ...original.report, shareId, settings: { ...original.report.settings, ...settings } } }));
    return f;
  };
  await page.setInputFiles('#importInput', await writeReport('theirs.photosheet.json', 'colleague-1', { title: 'Their Job', preparedBy: 'Colleague', footer: 'Their Co' }));
  await page.waitForFunction(() => document.querySelector('#currentName').textContent === 'Their Job');
  await page.click('#reportsBtn');
  await page.waitForSelector('#reports[open]');
  check(await page.locator('#reportList .report.current .sub', { hasText: 'From a shared file' }).count() === 1, 'imported report is labelled in the list');
  await page.click('#newReport');
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 0 && !document.querySelector('#reports').open);
  const carried = await page.evaluate(() => ({ preparedBy: state.settings.preparedBy, footer: state.settings.footer }));
  check(carried.preparedBy === 'Me' && carried.footer === 'My Co', `new report takes your details, not the open colleague's (${JSON.stringify(carried)})`);

  // A file that started as a copy of your report but now has another title warns before replacing.
  const siteShareId = await page.evaluate(async () => (await reportIndex()).find((r) => r.title === 'Site Visit' && r.origin === 'mine').shareId);
  const reportsBefore = await page.evaluate(async () => (await reportIndex()).length);
  const warning = new Promise((resolve) => page.once('dialog', (d) => { resolve(d.message()); d.dismiss(); }));
  await page.setInputFiles('#importInput', await writeReport('other.photosheet.json', siteShareId, { title: 'Other Job' }));
  check((await warning).includes('titles differ'), 'replacing with a differently titled file warns');
  await page.waitForFunction(() => document.querySelector('#currentName').textContent === 'Other Job');
  check(await page.evaluate(async (id) => { const l = await reportIndex(); return l.some((r) => r.shareId === id && r.title === 'Site Visit'); }, siteShareId)
    && await page.evaluate(async () => (await reportIndex()).length) === reportsBefore + 1, 'Cancel keeps your report and adds the file as another');
  check(await page.evaluate(async () => { const ids = (await reportIndex()).map((r) => r.shareId); return new Set(ids).size === ids.length; }),
    'kept copy does not share an identity with yours');

  page.once('dialog', (d) => d.accept());
  await page.click('#clearAll');
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 0);
  check(true, 'remove all');

  // iPhone HEIC photos convert (Chromium can't open HEIC itself), and the date taken is read from the photo.
  await page.setInputFiles('#files', [path.join(root, 'tests/fixtures/IMG_0001.HEIC'), path.join(root, 'tests/fixtures/exif-date.jpg')]);
  await page.waitForFunction(() => document.querySelectorAll('#list .item').length === 2, null, { timeout: 60000 });
  const imported = await page.evaluate(() => state.photos.map(({ name, w, h, taken }) => ({ name, w, h, taken })));
  check(imported[0].name === 'IMG_0001.HEIC' && imported[0].w === 1600 && imported[0].h === 1200, 'HEIC photo converted and added');
  check(imported[1].taken === '2024-03-02 11:22', `date taken read from the photo (${imported[1].taken})`);
  check(imported[0].taken === '2025-06-14 09:30', `HEIC date taken read (${imported[0].taken})`);

  // Date taken from every kind of file, with and without exifr (which can fail to load or to read a file).
  const expected = {
    'exif-date.jpg': '2024-03-02 11:22', 'exif-little-endian.jpg': '2024-12-31 23:59', 'xmp-date.jpg': '2025-09-30 07:45',
    'datetime-only.jpg': '2026-10-22 09:00', 'edited.jpg': '2025-05-01 10:00', 'bare-exif.png': '2023-07-04 18:30',
    'no-date.jpg': '', 'IMG_0001.HEIC': '2025-06-14 09:30',
  };
  const datesFrom = (withoutExifr) => page.evaluate(async ({ off, expected }) => {
    const saved = window.exifr;
    if (off) window.exifr = undefined;
    try {
      const out = {};
      for (const name of Object.keys(expected)) {
        const blob = await (await fetch(`tests/fixtures/${name}`)).blob();
        out[name] = await readTaken(new File([blob], name));
      }
      return out;
    } finally { window.exifr = saved; }
  }, { off: withoutExifr, expected });
  // A photo with no date gets a "Why?" button that explains what was found.
  await page.setInputFiles('#files', path.join(root, 'tests/fixtures/no-date.jpg'));
  await page.waitForFunction(() => state.photos.some((p) => p.name === 'no-date.jpg') && !importing);
  const whyText = new Promise((resolve) => page.once('dialog', (d) => { resolve(d.message()); d.accept(); }));
  await page.click('#list .item:last-child [data-act=why]');
  check((await whyText).includes('no-date.jpg: image/jpeg') && (await whyText).includes('DateTimeOriginal: none'), '"Why?" explains a missing date');
  await page.click('#list .item:last-child [data-act=remove]');

  // Dragging a photo onto the page reads its date the same way.
  await page.evaluate(async () => {
    const dt = new DataTransfer();
    dt.items.add(new File([await (await fetch('tests/fixtures/exif-little-endian.jpg')).blob()], 'dragged.jpg', { type: 'image/jpeg' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => state.photos.some((p) => p.name === 'dragged.jpg') && !importing);
  check(await page.evaluate(() => state.photos.find((p) => p.name === 'dragged.jpg').taken) === '2024-12-31 23:59', 'dragged-in photo gets its date taken');
  await page.click('#list .item:last-child [data-act=remove]');

  for (const off of [false, true]) {
    const got = await datesFrom(off);
    check(JSON.stringify(got) === JSON.stringify(expected), `dates read correctly ${off ? 'without' : 'with'} exifr: ${JSON.stringify(got)}`);
  }
  await page.fill('#list .item:nth-child(2) input.taken', '2026-01-01 00:00');
  await page.setInputFiles('#fixDatesInput', path.join(root, 'tests/fixtures/exif-date.jpg'));
  await page.waitForFunction(() => state.photos[1].taken === '2024-03-02 11:22');
  check(await page.inputValue('#list .item:nth-child(2) input.taken') === '2024-03-02 11:22', 'Fix dates reads the date from the original file');

  // Phone-sized layout: tabs switch panels.
  await page.setViewportSize({ width: 390, height: 800 });
  await page.click('.tabs [data-tab=previewPanel]');
  check(await page.isVisible('#previewPanel') && !(await page.isVisible('#photosPanel')), 'mobile tabs');
}

async function undoSectionsPresetsBackup() {
  // ---- Undo ----
  const names2 = (pg) => pg.evaluate(() => state.photos.map((p) => (isSection(p) ? `[${p.section}]` : p.name)).join());
  const stored = (pg, id) => pg.evaluate(async (i) => !!(await idb('blobs', 'get', i)), id);
  // The report as stored: its photo count, and how many images wait for Undo to go away.
  const onDisk = (pg, want) => soon(async () => want === await pg.evaluate(async () => `${JSON.parse(await idb('meta', 'get', 'report:' + state.id)).photos.length} photos, ${((await idb('meta', 'get', 'trash')) || []).length} waiting`));
  const pc = await newDevice();
  await pc.setInputFiles('#files', ['exif-date.jpg', 'exif-little-endian.jpg', 'xmp-date.jpg', 'edited.jpg'].map(fixture));
  await pc.waitForFunction(() => state.photos.length === 4 && !importing);
  const all4 = 'exif-date.jpg,exif-little-endian.jpg,xmp-date.jpg,edited.jpg';
  await pc.fill('#list .item:nth-child(2) textarea', 'Second photo');
  const second = await pc.evaluate(() => state.photos[1].id);
  await pc.click('#list .item:nth-child(2) [data-act=remove]');
  check(await names2(pc) === 'exif-date.jpg,xmp-date.jpg,edited.jpg', 'photo removed');
  await pc.click('#toast button');
  check(await names2(pc) === all4 && await pc.inputValue('#list .item:nth-child(2) textarea') === 'Second photo' && await stored(pc, second), 'Undo puts the photo back where it was, with its description');
  pc.once('dialog', (d) => d.accept());
  await pc.click('#clearAll');
  check(await names2(pc) === '' && await onDisk(pc, '0 photos, 4 waiting'), 'remove all empties the list');
  await pc.click('#toast button');
  check(await names2(pc) === all4 && await onDisk(pc, '4 photos, 0 waiting'), 'Undo brings every photo back in order');
  await pc.reload();
  await pc.waitForFunction(() => document.querySelectorAll('#list .item').length === 4);
  check(await pc.evaluate(() => state.photos.every((p) => blobs.has(p.id))), 'photos put back by Undo are still there after a reload');
  await pc.click('#list .item:nth-child(2) [data-act=remove]');
  await pc.evaluate(() => hideToast());
  check(await soon(async () => !(await stored(pc, second))), 'the image is deleted once Undo is gone');
  const last = await pc.evaluate(() => state.photos[2].id);
  await pc.click('#list .item:nth-child(3) [data-act=remove]');
  await onDisk(pc, '2 photos, 1 waiting');
  await pc.reload();
  await pc.waitForFunction(() => document.querySelectorAll('#list .item').length === 2);
  check(!(await stored(pc, last)), 'closing the page before Undo goes away still cleans up the image');
  await pc.setInputFiles('#files', ['exif-little-endian.jpg', 'edited.jpg'].map(fixture));
  await pc.waitForFunction(() => state.photos.length === 4 && !importing);

  // ---- Sections ----
  await pc.click('#list .item:nth-child(1) [data-act=section]');
  await pc.keyboard.type('Level 1');
  await pc.click('#list .item:nth-child(4) [data-act=section]');
  await pc.keyboard.type('Roof <b>');
  await pc.click('#addSection');
  await pc.keyboard.type('Empty');
  check(await names2(pc) === '[Level 1],exif-date.jpg,xmp-date.jpg,[Roof <b>],exif-little-endian.jpg,edited.jpg,[Empty]', 'section headings added above a photo and at the end');
  const sections = () => pc.$$eval('#pages .page', (els) => els.map((el) => [...el.querySelectorAll('.pg-section')].map((x) => x.textContent).join('+')).join('|'));
  check(await soon(async () => await sections() === 'Level 1|Roof <b>'), `each section starts a page with its heading, empty ones are left out (${await sections()})`);
  await settings(pc, 'layoutDlg', async () => { await pc.selectOption('[data-key=perPage]', '1'); await pc.check('[data-key=includeIndex]'); });
  check(await soon(async () => await sections() === 'Level 1+Roof <b>|Level 1|Level 1 (continued)|Roof <b>|Roof <b> (continued)'), `headings show in the index and on every page of a section (${await sections()})`);
  check(/Level 1.*2024-03-02 11:22 *2.*Roof <b>.*2024-12-31 23:59 *4/.test((await pc.textContent('#pages .page')).replace(/\s+/g, ' ')), 'index lists photos under their section with the right pages');
  const [secPdf] = await Promise.all([pc.waitForEvent('download'), pc.click('#exportBtn')]);
  check(((await readFile(await secPdf.path())).toString('latin1').match(/\/Type \/Page\b/g) || []).length === 5, 'pdf has the index and a page per photo');
  await pc.click('#list .item:nth-child(4) [data-act=up]');
  check(await names2(pc) === '[Roof <b>],exif-little-endian.jpg,edited.jpg,[Level 1],exif-date.jpg,xmp-date.jpg,[Empty]', 'a section moves with its photos');
  await pc.click('#sortName');
  check(await names2(pc) === '[Roof <b>],edited.jpg,exif-little-endian.jpg,[Level 1],exif-date.jpg,xmp-date.jpg,[Empty]', 'sorting stays inside each section');
  await pc.click('#list .item:nth-child(2) [data-act=down]');
  await pc.click('#list .item:nth-child(3) [data-act=down]');
  check(await names2(pc) === '[Roof <b>],exif-little-endian.jpg,[Level 1],edited.jpg,exif-date.jpg,xmp-date.jpg,[Empty]', 'a photo moves into the next section');
  const handle = async (n) => { const b = await pc.locator(`#list .item:nth-child(${n}) .handle`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await pc.evaluate(() => { document.querySelector('#photosPanel').scrollTop = 0; });
  const [from, to] = [await handle(3), await handle(4)];
  await pc.mouse.move(...from); await pc.mouse.down();
  await pc.mouse.move(to[0], to[1], { steps: 8 }); await pc.mouse.move(to[0], to[1] + 30, { steps: 4 }); await pc.waitForTimeout(200);
  await pc.mouse.up();
  check(await soon(async () => await names2(pc) === '[Roof <b>],exif-little-endian.jpg,edited.jpg,[Level 1],exif-date.jpg,xmp-date.jpg,[Empty]'), `dragging a heading changes where the section starts (${await names2(pc)})`);
  await pc.click('#list .item:nth-child(7) [data-act=remove]');
  check(await names2(pc) === '[Roof <b>],exif-little-endian.jpg,edited.jpg,[Level 1],exif-date.jpg,xmp-date.jpg' && await pc.isVisible('#toast button'), 'removing a heading keeps the photos');
  check(await pc.evaluate(() => {
    // Twelve sections of two photos: no index page may end with a heading.
    const keep = state.photos;
    state.photos = Array.from({ length: 12 }, (_, i) => [{ id: `s${i}`, section: `S${i}` }, ...[0, 1].map((k) => ({ id: `${i}-${k}`, name: 'x', caption: '', taken: '', w: 1, h: 1 }))]).flat();
    const all = pages(), index = all.filter((p) => p.kind === 'index');
    state.photos = keep;
    const rows = index.flatMap((p) => p.rows);
    return index.length === 2 && rows.length === 36 && index.every((p) => !p.rows[p.rows.length - 1].section)
      && rows.filter((r) => r.photo).every((r) => all[r.page - 1].photos.includes(r.photo));
  }), 'long index: right page numbers, and no heading alone at the bottom');

  // ---- Company presets ----
  check(!(await pc.locator('#presetDelete, #logoRemove, #logoSize').evaluateAll((els) => els.some((e) => getComputedStyle(e).display !== 'none'))), 'preset and logo controls are hidden until there is one');
  const savePreset = async (name) => {
    pc.once('dialog', (d) => d.accept(name));
    await pc.click('#presetSave');
    await pc.waitForFunction((n) => document.querySelector('#preset').value === n, name);
  };
  await settings(pc, 'projectDlg', async () => { await pc.fill('[data-key=title]', 'Tower'); await pc.fill('[data-key=preparedBy]', 'Pat'); });
  await pc.click('[data-open=layoutDlg]');
  await pc.setInputFiles('#logoInput', fixture('bare-exif.png'));
  await pc.waitForFunction(() => state.settings.logoId);
  await pc.fill('[data-key=footer]', 'Acme Inc');
  await pc.selectOption('[data-key=theme]', 'banded');
  await savePreset('Acme');
  await pc.click('#logoRemove');
  await pc.fill('[data-key=footer]', 'Beta LLC');
  await pc.selectOption('[data-key=theme]', 'minimal');
  await savePreset('Beta');
  const look = () => pc.evaluate(() => [state.settings.footer, state.settings.theme, state.settings.preparedBy, !!(state.settings.logoId && blobs.has(state.settings.logoId)), state.settings.title].join());
  await pc.selectOption('#preset', 'Acme');
  await pc.waitForFunction(() => state.settings.logoId);
  check(await look() === 'Acme Inc,banded,Pat,true,Tower' && await pc.inputValue('[data-key=footer]') === 'Acme Inc', 'choosing a preset switches logo, theme and footer, and leaves the job details');
  await pc.selectOption('#preset', 'Beta');
  await pc.waitForFunction(() => !state.settings.logoId);
  check(await look() === 'Beta LLC,minimal,Pat,false,Tower', 'a preset without a logo clears it');
  await pc.selectOption('#preset', 'Acme');
  await pc.waitForFunction(() => state.settings.logoId);
  check(await pc.evaluate(async () => { const p = (await presetList())[0]; return p.logoId !== state.settings.logoId && !!(await idb('blobs', 'get', p.logoId)); }), 'the preset keeps its own copy of the logo');
  await pc.click('#layoutDlg [data-close]');

  // ---- Back up everything, restore on another device ----
  await pc.click('#reportsBtn');
  await pc.waitForSelector('#reports[open]');
  check((await pc.textContent('#lastBackup')).includes('never') && await pc.locator('#lastBackup.due').count() === 1, 'says there has been no backup');
  await pc.click('#newReport');
  await pc.waitForFunction(() => state.photos.length === 0);
  check(await pc.inputValue('#preset') === 'Acme', 'a new report keeps the preset');
  await pc.setInputFiles('#files', fixture('edited.jpg'));
  await pc.waitForFunction(() => state.photos.length === 1 && !importing);
  await settings(pc, 'projectDlg', () => pc.fill('[data-key=title]', 'Bridge'));
  const toastText = (pg, part) => pg.waitForFunction((t) => document.querySelector('#toast').textContent.includes(t), part);
  const backup = async (pg) => {
    await pg.click('#reportsBtn');
    const [d] = await Promise.all([pg.waitForEvent('download'), pg.click('#backupAll')]);
    check(/^PhotoSheet backup \d{4}-\d\d-\d\d\.photosheet$/.test(d.suggestedFilename()), 'backup downloaded');
    const f = path.join(os.tmpdir(), `backup-${Date.now()}.photosheet`);
    await d.saveAs(f);
    await toastText(pg, 'Backed up');
    return f;
  };
  const backupFile = await backup(pc);
  await pc.click('#reportsBtn');
  await pc.waitForSelector('#reports[open]');
  check(!(await pc.textContent('#lastBackup')).includes('never') && await pc.locator('#lastBackup.due').count() === 0, 'shows when the last backup was made');
  await pc.click('#closeReports');

  const phone = await newDevice();
  const reportsOn = (pg) => pg.evaluate(async () => (await reportIndex()).map((r) => `${r.title}:${r.count}`).sort().join());
  const images_ = (pg) => pg.evaluate(async () => { // every image each report refers to is stored, and nothing else is
    const want = new Set((await presetList()).map((p) => p.logoId).filter(Boolean));
    for (const r of await reportIndex()) reportBlobIds(JSON.parse(await idb('meta', 'get', 'report:' + r.id))).forEach((i) => want.add(i));
    const db = await openDb();
    const have = await new Promise((r) => { const q = db.transaction('blobs').objectStore('blobs').getAllKeys(); q.onsuccess = () => r(q.result); });
    return have.length === want.size && have.every((k) => want.has(k));
  });
  await phone.click('#reportsBtn');
  await phone.setInputFiles('#restoreInput', backupFile);
  await toastText(phone, 'Restored 2 reports.');
  check(await reportsOn(phone) === 'Bridge:1,Tower:4' && await images_(phone), 'backup restores every report with its photos on a new device');
  check(await phone.textContent('#currentName') === 'Bridge', 'the latest report opens after restoring');
  check(await phone.evaluate(async () => (await presetList()).map((p) => p.name).join()) === 'Acme,Beta', 'company presets are restored');
  await phone.evaluate(async () => switchTo((await reportIndex()).find((r) => r.title === 'Tower').id));
  check(await names2(phone) === await pc.evaluate(async () => JSON.parse(await idb('meta', 'get', 'report:' + (await reportIndex()).find((r) => r.title === 'Tower').id)).photos.map((p) => (isSection(p) ? `[${p.section}]` : p.name)).join()), 'sections survive the backup');
  check(await phone.evaluate(async () => { const b = blobs.get(state.photos[1].id); return b.type === 'image/jpeg' && (await createImageBitmap(b)).width > 0; }), 'restored photos open');
  await phone.setInputFiles('#restoreInput', backupFile);
  await toastText(phone, 'already here');
  check(await reportsOn(phone) === 'Bridge:1,Tower:4' && await images_(phone), 'restoring the same backup again changes nothing');

  // Edited since the backup: Cancel keeps it, OK brings the backup version back, a full device changes nothing.
  await phone.fill('#list .item:nth-child(2) textarea', 'Edited on the phone');
  await phone.evaluate(() => flushSave());
  const caption = () => phone.inputValue('#list .item:nth-child(2) textarea');
  phone.once('dialog', (d) => { check(d.message().includes('1 report in this backup is also here') && d.message().includes('Tower'), 'asks before replacing an edited report'); d.dismiss(); });
  await phone.setInputFiles('#restoreInput', backupFile);
  await toastText(phone, 'Kept 1 report');
  check(await caption() === 'Edited on the phone', 'Cancel keeps the version here');
  await phone.evaluate(() => { window.realIdb = idb; let n = 0; window.idb = (store, op, ...rest) => (store === 'blobs' && op === 'put' && ++n > 1 ? Promise.resolve(undefined) : realIdb(store, op, ...rest)); });
  phone.once('dialog', (d) => d.accept());
  await phone.setInputFiles('#restoreInput', backupFile);
  await toastText(phone, "isn't enough free space");
  await phone.evaluate(() => { window.idb = realIdb; });
  await phone.reload();
  await phone.waitForFunction(() => document.querySelectorAll('#list .item').length === 6);
  check(await caption() === 'Edited on the phone' && await images_(phone), 'running out of space leaves the report as it was, with nothing half-copied');
  phone.once('dialog', (d) => d.accept());
  await phone.setInputFiles('#restoreInput', backupFile);
  await toastText(phone, 'Restored 1 report.');
  check(await caption() === '' && await images_(phone), 'OK brings back the version in the backup');
  const cut = path.join(os.tmpdir(), 'cut.photosheet');
  await writeFile(cut, (await readFile(backupFile)).subarray(0, -500));
  await phone.setInputFiles('#restoreInput', cut);
  await toastText(phone, 'incomplete');
  check(await reportsOn(phone) === 'Bridge:1,Tower:4', 'an incomplete backup file is refused');

  // A shared report file keeps its sections too.
  await phone.click('#reportsBtn');
  const [shared] = await Promise.all([phone.waitForEvent('download'), phone.click('#exportReport')]);
  await pc.evaluate(async () => { for (const r of await reportIndex()) if (r.title === 'Tower') await deleteReport(r.id); });
  await pc.setInputFiles('#importInput', await shared.path());
  await toastText(pc, 'Opened "Tower" (4 photos)');
  check(await names2(pc) === await names2(phone), 'a shared report file keeps its sections');
}

// Open the app with the server and the library hosts gone.
async function offline() {
  const html = await readFile(path.join(root, 'index.html'), 'utf8'), worker = await readFile(path.join(root, 'sw.js'), 'utf8');
  const cdn = [...html.matchAll(/https:\/\/(?:cdnjs|cdn)\.[^'"]+\.js/g)].map((m) => m[0]);
  check(cdn.length === 4 && cdn.every((u) => worker.includes(`'${u}'`)), 'sw.js keeps every library the page uses');
  await Promise.all([...worker.matchAll(/'((?:icon|manifest)[^']+)'/g)].map((m) => access(path.join(root, m[1]))));
  const host = serve(), field = await newDevice('allow', host);
  await field.waitForFunction(() => document.querySelector('#offlineState').textContent.includes('Ready'), null, { timeout: 30000 });
  await field.setInputFiles('#files', fixture('exif-date.jpg'));
  await field.waitForFunction(() => state.photos.length === 1 && !importing);
  await field.evaluate(() => flushSave());
  await field.context().unrouteAll();
  await field.context().route(/^https:/, (route) => route.abort());
  host.close(); host.closeAllConnections();
  await field.reload();
  await field.waitForFunction(() => window.jspdf && window.Sortable && window.exifr && document.querySelectorAll('#list .item').length === 1);
  check(true, 'opens offline with its report');
  await field.setInputFiles('#files', fixture('IMG_0001.HEIC'));
  await field.waitForFunction(() => state.photos.length === 2 && !importing, null, { timeout: 60000 });
  const [offlinePdf] = await Promise.all([field.waitForEvent('download'), field.click('#exportBtn')]);
  check((await readFile(await offlinePdf.path())).subarray(0, 5).toString() === '%PDF-', 'adds an iPhone photo and makes a PDF offline');
}

try {
  await Promise.all([basics(), undoSectionsPresetsBackup(), offline()]);
  check(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join('; ') : ''));
} finally {
  await browser.close();
  server.close();
}
