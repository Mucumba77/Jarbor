// Node 24, playwright-core und Chrome. Ausschließlich für lokale QS-Instanzen.
// Die eigenen Repositories und Testartefakte bleiben erhalten.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD fehlen.');
const browser = await chromium.launch({
  channel:process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{ width, height }, isMobile:mobile, hasTouch:mobile, acceptDownloads:true,
    locale:'de-DE', reducedMotion:'reduce', serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const run = 'qa-file-ui-' + randomUUID().slice(0, 8);
  const source = run + '-a', copy = run + '-b', moved = run + '-c';
  const repos = [source, copy, moved];
  const dir = 'com/firma/qa/' + run + '/1.0';
  const name = run + '-1.0.pom', path = dir + '/' + name;
  const file = Buffer.from('<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId>'
    + '<artifactId>' + run + '</artifactId><version>1.0</version></project>');
  const digest = algo => createHash(algo).update(file).digest('hex');
  const button = (name, root = page) => root.getByRole('button', { name, exact:true });
  const dialog = page.getByRole('dialog');
  const click = name => button(name, dialog).click();
  const menu = async () => { if (mobile) await button('Menü öffnen').click(); };
  const fit = async () => {
    assert(!await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open]')]
      .some(el => el.scrollWidth > el.clientWidth + 1)));
  };
  const respond = async (endpoint, action) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === server.origin + '/api/v1/' + endpoint && r.request().method() === 'POST'),
      action()
    ]);
    assert.equal(response.status(), 200);
    return response.json();
  };
  const repository = page.getByRole('combobox', { name:'Repository', exact:true });
  const search = page.getByRole('searchbox', { name:'Pfad, Koordinaten oder Prüfsumme', exact:true });
  const open = async (repo, origin) => {
    await repository.selectOption(repo);
    await search.fill(name);
    const row = page.locator('tbody tr').filter({ has:button(name) }).filter({ hasText:repo });
    await button(name, row).click();
    await dialog.getByText(digest('sha256'), { exact:true }).waitFor();
    await dialog.getByText(origin, { exact:false }).first().waitFor();
    await fit();
  };
  const affected = async () => {
    const list = dialog.getByRole('list', { name:'Betroffene Dateien' });
    await list.getByText(path, { exact:true }).waitFor();
    assert.equal(await list.getByRole('listitem').count(), 1);
    await fit();
  };
  const preview = async () => {
    await fit();
    const result = await respond('artifacts/preview', () => click('Vorschau'));
    assert.equal(result.count, 1);
    assert.equal(result.bytes, file.length);
    assert.deepEqual(result.paths, [path]);
    await affected();
  };
  const apply = async label => {
    const result = await respond('artifacts/apply', () => click(label));
    assert.equal(result.count, 1);
    await dialog.waitFor({ state:'hidden' });
    if (result.trashId) ids.add(result.trashId);
    return result.trashId;
  };
  const verify = async (repo, present = true) => {
    const res = await context.request.get(server.origin + '/artifactory/' + repo + '/' + path, { maxRedirects:0 });
    assert.equal(res.status(), present ? 200 : 404);
    if (present) assert((await res.body()).equals(file));
  };
  const restore = async (key, id) => {
    const row = page.locator('tbody tr').filter({ hasText:key }).filter({ hasText:run });
    await button('Wiederherstellen', row).click();
    await affected();
    const restored = await respond('trash/' + id + '/restore', () => click('Wiederherstellen'));
    assert.equal(restored.count, 1);
    await dialog.waitFor({ state:'hidden' });
    await row.waitFor({ state:'detached' });
    ids.delete(id);
    await verify(key);
  };
  const ids = new Set();
  let step = 'Anmelden', status = 0, errors = 0;
  try {
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      const mutation = !['GET', 'HEAD'].includes(req.method());
      let permitted = url.origin === server.origin && !req.headers().authorization
        && (!mutation || req.headers()['x-depot-ui'] === '1');
      if (mutation && url.pathname.startsWith('/api/v1/artifacts/')) {
        const data = req.postDataJSON();
        permitted &&= repos.includes(data.repo) && data.path === path && (!data.targetRepo || repos.includes(data.targetRepo));
      }
      if (mutation && url.pathname.startsWith('/api/v1/trash/')) permitted &&= ids.has(url.pathname.split('/')[4]);
      if (!permitted) { errors++; return route.abort(); }
      return route.continue();
    });
    page.on('pageerror', () => errors++);
    page.on('response', r => { if (r.status() >= 400) { errors++; status = r.status(); } });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    step = 'Leere lokale Testziele';
    for (const key of repos) {
      const created = await sessionRequest(context, 'post', server.origin + '/api/v1/repositories', {
        data:{ key, type:'local', policy:'release' }, maxRedirects:0,
        headers:{ 'X-Depot-UI':'1', Origin:server.origin }
      });
      assert.equal(created.status(), 201);
    }
    await page.reload();
    await page.locator('.workspace').waitFor();
    await menu();
    await page.getByRole('link', { name:'Artefakte', exact:true }).click();
    step = 'POM hochladen';
    await button('Datei hochladen').click();
    await dialog.getByLabel('Lokales Repository').selectOption(source);
    await dialog.locator('input[type=file]').setInputFiles({ name, mimeType:'application/xml', buffer:file });
    await dialog.getByLabel('Zielpfad mit Dateiname').fill(path);
    await click('Hochladen');
    await dialog.waitFor({ state:'hidden' });
    await verify(source);

    step = 'Verzeichnisbaum und Dateidetails';
    await repository.selectOption(copy);
    await repository.selectOption(source);
    for (const segment of dir.split('/')) await button(segment).click();
    await fit();
    await button(name).click();
    await dialog.getByText(digest('sha256'), { exact:true }).waitFor();
    await dialog.getByText(path, { exact:true }).waitFor();
    await dialog.getByText('Weitere Prüfsummen', { exact:true }).click();
    for (const algo of ['sha512','sha1','md5']) await dialog.getByText(digest(algo), { exact:true }).waitFor();
    await fit();

    step = 'Kopie vorab prüfen und abbrechen';
    await click('Datei kopieren');
    await dialog.getByLabel('Ziel-Repository').selectOption(source);
    assert(await button('Vorschau', dialog).isDisabled());
    await dialog.getByLabel('Ziel-Repository').selectOption(copy);
    assert.equal(await dialog.getByLabel('Zielpfad mit Dateiname').inputValue(), path);
    await preview();
    await click('Abbrechen');
    await verify(source);
    await verify(copy, false);
    step = 'Einzeldatei kopieren';
    await open(source, 'Upload');
    await click('Datei kopieren');
    await dialog.getByLabel('Ziel-Repository').selectOption(copy);
    await preview();
    await apply('Kopieren');
    await verify(source);
    await verify(copy);

    step = 'Version verschieben';
    await open(copy, 'Kopie');
    await click('Verschieben');
    await click('Ganze Version');
    await dialog.getByLabel('Ziel-Repository').selectOption(moved);
    assert.equal(await dialog.getByLabel('Zielpfad mit Dateiname').count(), 0);
    await preview();
    const moveId = await apply('Verschieben');
    assert(moveId);
    await verify(copy, false);
    await verify(moved);
    step = 'Löschen nach Vorschau';
    await open(source, 'Upload');
    await click('Löschen');
    await preview();
    await click('Zurück');
    assert.equal(await button('In den Papierkorb', dialog).count(), 0);
    await verify(source);
    await preview();
    const deleteId = await apply('In den Papierkorb');
    assert(deleteId);
    await verify(source, false);

    step = 'Papierkorb und Wiederherstellung';
    await button('Papierkorb').click();
    await fit();
    await restore(source, deleteId);
    await restore(copy, moveId);
    await verify(moved);
    await button('Dateien').click();
    await open(source, 'Wiederhergestellt');
    step = 'Download nach Wiederherstellung';
    const [download] = await Promise.all([page.waitForEvent('download'), click('Herunterladen')]);
    assert.equal(download.suggestedFilename(), name);
    const chunks = [];
    for await (const chunk of await download.createReadStream()) chunks.push(chunk);
    assert(Buffer.concat(chunks).equals(file));
    await click('Schließen');
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors, 0);
    console.log('Artefaktverwaltung ' + width + '×' + height + ' OK');
  } catch (error) {
    const line = error.stack?.match(/artifacts-browser\.mjs:(\d+):/)?.[1] || '?';
    throw new Error(width + '×' + height + ' – ' + step + ', Zeile ' + line
      + ', ' + error.name + (status ? ', HTTP ' + status : ''));
  } finally { await context.close(); }
}
try {
  await exercise(1440, 900);
  await exercise(390, 844);
  await exercise(320, 700);
} finally { await browser.close(); }
