// Node 24, playwright-core, Chrome. Nur lokal und seriell auf einer isolierten QS-Instanz.
// Ändert vorübergehend den Quoten-Grenzwert. Quittiert nur eigene Vorfälle.
// Die Test-Repositories und ihre Dateien bleiben mit aufgehobener Quote erhalten.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

assert.equal(process.env.DEPOT_QA_FIXTURE, '1', 'Ausschließlich mit DEPOT_QA_FIXTURE=1 ausführen.');
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const browser = await chromium.launch({
  channel:process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{ width, height }, isMobile:mobile, hasTouch:mobile, locale:'de-DE',
    reducedMotion:'reduce', serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  const api = '/api/v1/', monitor = api + 'monitoring', settings = monitor + '/settings';
  const repo = 'qa-monitor-ui-' + randomUUID().slice(0, 10);
  const marker = randomUUID();
  const faultId = randomUUID();
  const measurement = response => response.request().method() === 'GET' && response.url() === server.origin + monitor;
  const simulated = response => measurement(response) && response.status() === 503 &&
    response.headers()['x-depot-qa-fault'] === faultId;
  const file = '/artifactory/' + repo + '/com/firma/qa/' + marker + '/1.0/example-1.0.jar';
  const headers = { 'X-Depot-UI':'1', Origin:server.origin };
  const direct = async (endpoint, method, data, status) => {
    const url = new URL(endpoint, server);
    assert.equal(url.origin, server.origin);
    const response = await sessionRequest(context, 'fetch', url.href, { method, data, headers, maxRedirects:0 });
    assert.equal(response.status(), status);
    return response;
  };
  const get = async endpoint => (await direct(endpoint, 'GET', undefined, 200)).json();
  const button = (name, root = page) => root.getByRole('button', { name, exact:true });
  const dialog = page.getByRole('dialog');
  const menu = async () => { if (mobile) await button('Menü öffnen').click(); };
  const nav = async name => {
    await menu();
    await page.getByRole('link', { name, exact:true }).click();
    await page.getByRole('heading', { name, level:1, exact:true }).waitFor();
  };
  const fit = async () => {
    assert(!await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open],.monitor .panel,.sidebar,.topline')]
      .some(el => el.scrollWidth > el.clientWidth + 1)));
  };
  const trigger = async (endpoint, method, action) => {
    // Both changes must update the bell immediately, without waiting for its 30 s interval.
    const updated = page.waitForResponse(r => r.url() === server.origin + endpoint && r.request().method() === method)
      .then(response => {
        assert.equal(response.status(), 204);
        return page.waitForResponse(r => r.url() === server.origin + monitor + '/summary' && r.request().method() === 'GET', { timeout:8000 });
      });
    const [summary] = await Promise.all([updated, action()]);
    assert.equal(summary.status(), 200);
    const update = await summary.json();
    await page.locator('.monitor-bell').getByText(update.unread.toLocaleString('de-DE'), { exact:true }).waitFor({ timeout:3000 });
  };
  const quota = async limited => {
    const row = (await get(api + 'storage')).repositories.find(r => r.key === repo);
    assert(row && row.activeBytes > 0);
    await direct(api + 'storage/quota', 'PUT', {
      repo, quotaBytes:limited ? row.activeBytes : 0, revision:row.revision
    }, 204);
  };
  const fields = ['heapPercent','diskPercent','quotaPercent','failures','backupHours','cpuPercent','databaseMs','requests5m'];
  const matches = (one, other) => fields.every(key => one[key] === other[key]);
  let step = 'Anmeldung', errors = 0, status = 0, original, proposed, revision, ackPath;
  let limited = false, settingsSent = false;
  const reset = async () => {
    if (limited) {
      await quota(false);
      limited = false;
    }
    if (settingsSent) {
      const current = (await get(monitor)).settings;
      if (!matches(current,original)) {
        assert(matches(current, proposed) && (!revision || current.revision === revision),
          'Geänderte fremde Konfiguration bleibt unangetastet.');
        await direct(settings, 'PUT', { ...original, revision:current.revision }, 204);
        assert(matches((await get(monitor)).settings, original));
      }
      settingsSent = false;
    }
  };
  try {
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      let allowed = url.origin === server.origin && !req.headers().authorization;
      if (!['GET', 'HEAD'].includes(req.method())) {
        const path = url.pathname;
        const body = req.postDataJSON();
        const auth = req.method() === 'POST' && [api+'auth/login',api+'auth/logout'].includes(path);
        const change = req.method() === 'PUT' && path === settings && !settingsSent && !!proposed &&
          body.revision === original.revision && matches(body, proposed);
        const acknowledge = req.method() === 'POST' && path === ackPath;
        allowed &&= req.headers()['x-depot-ui'] === '1' && (auth || change || acknowledge);
        if (allowed && change) settingsSent = true;
      }
      if (!allowed) { errors++; return route.abort(); }
      return route.continue();
    });
    page.on('pageerror', () => errors++);
    page.on('response', r => { if (r.status() >= 400 && !simulated(r)) { errors++; status = r.status(); } });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    step = 'Messdaten anlegen';
    original = (await get(monitor)).settings;
    proposed = { ...original, quotaPercent:original.quotaPercent === 100 ? 99 : original.quotaPercent + 1 };
    await direct(api+'repositories', 'POST', { key:repo, type:'local', policy:'mixed' }, 201);
    await direct(file, 'PUT', Buffer.from(randomUUID()), 201);
    await direct(file, 'GET', undefined, 200);
    const missing = await direct(file + '.missing', 'GET', undefined, 404);
    const requestId = missing.headers()['x-request-id'];
    assert(requestId);
    await quota(true);
    limited = true;
    const initial = await get(monitor);
    const alert = initial.alerts.find(a => !a.resolved && !a.acknowledged && a.repo === repo && a.code === 'quota');
    assert(alert && initial.unread > 0);
    ackPath = monitor + '/alerts/' + encodeURIComponent(alert.id) + '/ack';

    step = 'Benachrichtigungszähler außerhalb des Dashboards';
    await page.reload();
    const bell = page.getByRole('link', { name:/^Benachrichtigungen/ });
    await bell.getByText(initial.unread.toLocaleString('de-DE'), { exact:true }).waitFor();
    await fit();
    await bell.click();
    await page.getByRole('heading', { level:1, name:'Monitoring' }).waitFor();
    const issue = page.locator('li[data-alert="' + alert.id + '"]');
    await button('Quittieren', issue).waitFor();
    await page.getByRole('heading', { name:'System und Ressourcen' }).waitFor();
    await fit();

    if (!mobile) {
      step = 'Fehlgeschlagene Messung und erneuter Abruf';
      const timestamp = page.locator('.page-heading p');
      const resources = page.locator('.monitor-resources');
      const oldTime = await timestamp.innerText();
      const oldValues = await resources.innerText();
      assert(await button('Grenzwerte').isEnabled() && await button('Quittieren', issue).isEnabled());
      // Nur den unmittelbar nächsten Messabruf dieser Seite simulieren. Andere Requests
      // und der echte Wiederholungsversuch durchlaufen weiterhin die Kontextprüfung.
      await page.route(server.origin + monitor, route => {
        const request = route.request();
        if (request.method() !== 'GET' || request.headers().authorization) return route.fallback();
        return route.fulfill({
          status:503, headers:{ 'x-depot-qa-fault':faultId },
          json:{ message:'Messung vorübergehend nicht verfügbar.' }
        });
      }, { times:1 });
      await Promise.all([
        page.waitForResponse(simulated, { timeout:8000 }),
        button('Aktualisieren').click()
      ]);
      const stale = page.getByText('Systemzustand · Veraltet', { exact:true });
      await stale.waitFor({ timeout:5000 });
      await page.locator('.monitor-retry [role="alert"]').getByText(/Messung vorübergehend nicht verfügbar/).waitFor();
      assert.equal(await timestamp.innerText(), oldTime);
      assert.equal(await resources.innerText(), oldValues);
      assert(await button('Grenzwerte').isDisabled());
      assert(await button('Quittieren', issue).isDisabled());
      await fit();
      const [recovered] = await Promise.all([
        page.waitForResponse(measurement, { timeout:8000 }),
        button('Erneut versuchen', page.locator('.monitor-retry')).click()
      ]);
      assert.equal(recovered.status(), 200);
      assert((await recovered.json()).alerts.some(a => a.id === alert.id));
      await stale.waitFor({ state:'detached', timeout:5000 });
      assert.equal(await page.locator('.monitor-retry').count(), 0);
      assert(await button('Grenzwerte').isEnabled() && await button('Quittieren', issue).isEnabled());
    }

    step = 'Zeitverlauf und Repository-Statistiken';
    const timeline = page.locator('.traffic-history');
    await button('HTTP 4xx', timeline).click();
    assert.equal(await button('HTTP 4xx', timeline).getAttribute('aria-pressed'), 'true');
    await timeline.getByRole('slider').press('Home');
    await timeline.getByText('Minutenwerte als Tabelle', { exact:true }).click();
    assert(await timeline.locator('tbody tr').count() > 0);
    await fit();
    await page.getByLabel('Repository suchen', { exact:true }).fill(repo);
    const row = page.locator('.traffic-table tbody tr');
    assert.equal(await row.count(), 1);
    assert((await row.innerText()).includes(repo));
    assert.equal((await row.locator('td').nth(3).innerText()).trim(), '1 / 0');

    step = 'Fehlerfilter und Anfrage-ID';
    await page.getByLabel('Fehler durchsuchen', { exact:true }).fill(requestId);
    await page.getByLabel('Statusklasse', { exact:true }).selectOption('5');
    await page.locator('.error-log').getByText('Keine Treffer', { exact:true }).waitFor();
    await page.getByLabel('Statusklasse', { exact:true }).selectOption('4');
    await page.getByLabel('Bereich', { exact:true }).selectOption('maven');
    await page.locator('.failure-table').getByText(requestId, { exact:true }).waitFor();
    assert.equal(await page.locator('.failure-table tbody tr').count(), 1);
    assert(!(await page.locator('.monitor').innerText()).includes(marker));
    await fit();

    step = 'Grenzwerte bearbeiten und Eingaben prüfen';
    await button('Grenzwerte').click();
    const limit = dialog.locator('#quotaPercent');
    await limit.fill('101');
    assert(!await limit.evaluate(el => el.validity.valid));
    await limit.fill(String(proposed.quotaPercent));
    await fit();
    await trigger(settings, 'PUT', () => button('Speichern', dialog).click());
    await dialog.waitFor({ state:'hidden' });
    const updated = (await get(monitor)).settings;
    assert(matches(proposed,updated) && original.revision !== updated.revision);
    revision = updated.revision;
    step = 'Vorfall quittieren';
    await trigger(ackPath, 'POST', () => button('Quittieren', issue).click());
    await issue.getByText(/Quittiert von/).waitFor();
    const marked = await get(monitor);
    assert(marked.alerts.some(a => a.id === alert.id && a.acknowledged && !a.resolved));
    await bell.getByText(marked.unread.toLocaleString('de-DE'), { exact:true }).waitFor({ timeout:3000 });
    await nav('Repositories');
    await bell.getByText(marked.unread.toLocaleString('de-DE'), { exact:true }).waitFor();
    step = 'Behebung und Rücksetzen';
    await reset();
    await nav('Monitoring');
    await page.getByText(/Behobene Meldungen/).click();
    await issue.getByText('Behoben · ' + repo, { exact:true }).waitFor();
    await fit();
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors, 0);
    console.log('Monitoring ' + width + '×' + height + ' OK');
  } catch (error) {
    const line = error.stack?.match(/monitoring-browser\.mjs:(\d+):/)?.[1] || '?';
    throw new Error(width + '×' + height + ' – ' + step + ', Zeile ' + line
      + ', ' + error.name + (status ? ', HTTP ' + status : ''));
  } finally {
    try { await reset(); } finally { await context.close(); }
  }
}

try {
  await exercise(1440, 900);
  await exercise(390, 844);
  await exercise(320, 680);
} finally { await browser.close(); }
