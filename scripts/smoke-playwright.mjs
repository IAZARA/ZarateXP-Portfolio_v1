import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

// SMOKE_SITE_ROOT permite probar el sitio armado (dist/) en lugar del código fuente.
const root = path.resolve(import.meta.dirname, '..', process.env.SMOKE_SITE_ROOT || '.');
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8'
};

function createVerifiedGitHubFixture() {
  const end = new Date();
  end.setUTCHours(12, 0, 0, 0);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 364);
  let bonusRemaining = 72;
  const days = Array.from({ length: 365 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    let count = 0;
    if (index % 2 === 0) {
      count = 4 + (bonusRemaining > 0 ? 1 : 0);
      bonusRemaining -= bonusRemaining > 0 ? 1 : 0;
    }
    return {
      date: date.toISOString().slice(0, 10),
      weekday: date.getUTCDay(),
      count,
      level: count === 0 ? 0 : count >= 5 ? 4 : 3
    };
  });
  const weeks = [];
  for (let index = 0; index < days.length; index += 7) {
    const chunk = days.slice(index, index + 7);
    weeks.push({ firstDay: chunk[0].date, days: chunk });
  }
  const activeDays = days.filter((day) => day.count > 0);
  return {
    schemaVersion: 3,
    generatedAt: new Date().toISOString(),
    source: { provider: 'GitHub GraphQL API', scope: 'authenticated-owner', viewerLogin: 'IAZARA', privateCountsAnonymized: true, valid: true },
    profile: { username: 'IAZARA', name: 'Ivan Agustin Zarate', url: 'https://github.com/IAZARA', avatarUrl: '', publicRepositories: 15 },
    period: { from: days[0].date, to: days.at(-1).date },
    summary: {
      totalContributions: days.reduce((sum, day) => sum + day.count, 0),
      activeDays: activeDays.length,
      longestStreak: 1,
      currentStreak: days.at(-1).count > 0 ? 1 : 0,
      busiestDay: activeDays.reduce((best, day) => !best || day.count > best.count ? day : best, null),
      latestActiveDay: activeDays.at(-1)
    },
    weeks
  };
}

const githubActivityFixture = createVerifiedGitHubFixture();

function createLowGitHubFixture() {
  const fixture = structuredClone(githubActivityFixture);
  const days = fixture.weeks.flatMap((week) => week.days);
  let remainingReduction = fixture.summary.totalContributions - 722;
  for (const day of days) {
    if (remainingReduction <= 0) break;
    const reduction = Math.min(day.count, remainingReduction);
    day.count -= reduction;
    remainingReduction -= reduction;
    day.level = day.count === 0 ? 0 : day.count >= 5 ? 4 : day.count >= 3 ? 3 : day.count >= 2 ? 2 : 1;
  }
  const activeDays = days.filter((day) => day.count > 0);
  fixture.summary = {
    ...fixture.summary,
    totalContributions: days.reduce((sum, day) => sum + day.count, 0),
    activeDays: activeDays.length,
    busiestDay: activeDays.reduce((best, day) => !best || day.count > best.count ? day : best, null),
    latestActiveDay: activeDays.at(-1) || null
  };
  return fixture;
}

const lowGitHubActivityFixture = createLowGitHubFixture();

function createStaticServer() {
  const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url || '/', 'http://localhost');
    const decodedPath = decodeURIComponent(requestUrl.pathname);
    const requestedPath = decodedPath === '/' ? '/index.html' : decodedPath;
    const filePath = path.normalize(path.join(root, requestedPath));

    if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      response.writeHead(404);
      response.end('Not found');
      return;
    }

    const fileSize = fs.statSync(filePath).size;
    const range = request.headers.range;

    if (range) {
      const match = range.match(/bytes=(\d+)-(\d*)/);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Number(match[2]) : fileSize - 1;
        response.writeHead(206, {
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream'
        });
        fs.createReadStream(filePath, { start, end }).pipe(response);
        return;
      }
    }

    response.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': fileSize,
      'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream'
    });
    fs.createReadStream(filePath).pipe(response);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function jsonRoute(route, payload, headers = {}) {
  return route.fulfill({
    status: 200,
    contentType: 'application/json; charset=utf-8',
    headers,
    body: JSON.stringify(payload)
  });
}

async function installApiFixtures(page) {
  await page.route('**/assets/data/github-activity.json*', (route) => jsonRoute(route, githubActivityFixture));
  const countryFixture = {
    name: {
      common: 'Argentina',
      official: 'República Argentina',
      native: { spa: { common: 'Argentina', official: 'República Argentina' } }
    },
    capital: ['Buenos Aires'],
    region: 'Americas',
    subregion: 'South America',
    population: 45808747,
    area: 2780400,
    languages: { spa: 'Spanish' },
    currencies: { ARS: { name: 'Argentine peso', symbol: '$' } },
    timezones: ['UTC-03:00'],
    cca2: '',
    cca3: 'ARG',
    borders: ['BOL', 'BRA', 'CHL', 'PRY', 'URY']
  };
  const countries = [
    countryFixture,
    ...Array.from({ length: 101 }, (_, index) => ({
      name: { common: `Fixture Country ${index}`, official: `Fixture Country ${index}` },
      cca3: `X${String(index).padStart(2, '0')}`,
      capital: [],
      region: 'Fixture',
      area: 1,
      population: 1,
      languages: {},
      currencies: {},
      timezones: []
    }))
  ];

  await page.route('https://geocoding-api.open-meteo.com/**', (route) => jsonRoute(route, {
    results: [{
      id: 3435910,
      name: 'Buenos Aires',
      latitude: -34.6037,
      longitude: -58.3816,
      country: 'Argentina',
      admin1: 'Ciudad Autónoma de Buenos Aires',
      population: 3120612,
      timezone: 'America/Argentina/Buenos_Aires'
    }]
  }));

  await page.route('https://api.open-meteo.com/**', (route) => jsonRoute(route, {
    timezone: 'America/Argentina/Buenos_Aires',
    timezone_abbreviation: '-03',
    current: {
      time: '2026-07-11T18:00',
      temperature_2m: 13.4,
      relative_humidity_2m: 72,
      apparent_temperature: 12.1,
      precipitation: 0,
      wind_speed_10m: 11.5,
      weather_code: 2,
      is_day: 1
    },
    current_units: {
      relative_humidity_2m: '%',
      precipitation: 'mm',
      wind_speed_10m: 'km/h'
    },
    daily: {
      time: ['2026-07-11', '2026-07-12', '2026-07-13', '2026-07-14', '2026-07-15'],
      weather_code: [2, 3, 61, 1, 0],
      temperature_2m_max: [16, 17, 14, 18, 19],
      temperature_2m_min: [8, 9, 7, 8, 10],
      precipitation_probability_max: [10, 20, 70, 15, 5],
      sunrise: [],
      sunset: []
    }
  }));

  await page.route('https://api.github.com/users/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/repos')) {
      return jsonRoute(route, [{
        id: 1,
        name: 'ZarateXP-Portfolio_v1',
        html_url: 'https://github.com/IAZARA/ZarateXP-Portfolio_v1',
        description: 'Portfolio interactivo con estética Windows XP.',
        language: 'JavaScript',
        stargazers_count: 7,
        forks_count: 2,
        pushed_at: '2026-07-11T12:00:00Z',
        archived: false
      }], { 'x-ratelimit-remaining': '58', 'x-ratelimit-reset': '1783800000' });
    }
    return jsonRoute(route, {
      login: 'IAZARA',
      name: 'Ivan Agustin Zarate',
      html_url: 'https://github.com/IAZARA',
      public_repos: 18,
      followers: 12,
      following: 9,
      location: 'Buenos Aires, Argentina',
      bio: 'AI Solution Architect at ACSYS | Software, Data & AI Solutions'
    }, { 'x-ratelimit-remaining': '59', 'x-ratelimit-reset': '1783800000' });
  });

  await page.route('https://raw.githubusercontent.com/mledoze/countries/**', (route) => jsonRoute(route, countries));
  await page.route('https://api.worldbank.org/**', (route) => jsonRoute(route, [
    { page: 1, pages: 1, per_page: 1, total: 1 },
    [{ countryiso3code: 'ARG', date: '2025', value: 45851378 }]
  ]));
}

async function openApp(page, appId) {
  await page.evaluate((id) => window.zarateXP.appManager.openApp(id), appId);
  const appWindow = page.locator(`#windows-container .window[data-window-id="${appId}"]`);
  await appWindow.waitFor({ state: 'visible', timeout: 12000 });
  return appWindow;
}

const MOBILE_HOME_IDS = [
  'recruiter-route',
  'media-player',
  'resume',
  'projects',
  'contact',
  'documents',
  'api-center',
  'n8n-flows',
  'my-computer',
  'pinball'
];

const MOBILE_GROUPED_IDS = [
  'about-me',
  'certificates',
  'winamp',
  'notepad',
  'pdf-studio',
  'minesweeper',
  'solitaire'
];

async function auditMobileDesktopViewport(browser, baseUrl, viewport) {
  const context = await browser.newContext({
    viewport,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2
  });

  try {
    await context.addInitScript(() => {
      try {
        localStorage.setItem('zarateXP_session', 'active');
      } catch (error) {
        // about:blank no expone localStorage; la inicializacion se repite al navegar.
      }
    });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.desktopManager && window.zarateXP?.appManager?.windowManager), null, { timeout: 12000 });

    const desktopAudit = await page.evaluate(({ expectedHome, expectedGrouped }) => {
      const icons = Array.from(document.querySelectorAll('.desktop-icons > .desktop-icon'));
      const visible = icons.filter((icon) => getComputedStyle(icon).display !== 'none');
      const visibleByOrder = [...visible].sort((left, right) => Number(left.dataset.mobileOrder) - Number(right.dataset.mobileOrder));
      const taskbarRect = document.querySelector('.taskbar').getBoundingClientRect();
      const rects = visible.map((icon) => ({ id: icon.dataset.programName, rect: icon.getBoundingClientRect() }));
      const overlapPairs = [];
      for (let leftIndex = 0; leftIndex < rects.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < rects.length; rightIndex += 1) {
          const left = rects[leftIndex];
          const right = rects[rightIndex];
          const overlaps = left.rect.left < right.rect.right
            && left.rect.right > right.rect.left
            && left.rect.top < right.rect.bottom
            && left.rect.bottom > right.rect.top;
          if (overlaps) overlapPairs.push(`${left.id}:${right.id}`);
        }
      }

      return {
        visibleIds: visibleByOrder.map((icon) => icon.dataset.programName),
        groupedHidden: expectedGrouped.every((id) => {
          const icon = icons.find((candidate) => candidate.dataset.programName === id);
          return icon && getComputedStyle(icon).display === 'none';
        }),
        declarativeOrder: visibleByOrder.every((icon, index) => Number(icon.dataset.mobileOrder) === index + 1),
        twoColumns: new Set(rects.map(({ rect }) => Math.round(rect.left))).size === 2,
        contained: rects.every(({ rect }) => rect.left >= -1
          && rect.right <= window.innerWidth + 1
          && rect.top >= -1
          && rect.bottom <= taskbarRect.top + 1),
        overlapPairs,
        expectedHome
      };
    }, { expectedHome: MOBILE_HOME_IDS, expectedGrouped: MOBILE_GROUPED_IDS });

    ensure(desktopAudit.visibleIds.join(',') === MOBILE_HOME_IDS.join(','), `La portada móvil no respetó los 10 accesos y su orden (${JSON.stringify(desktopAudit)})`);
    ensure(desktopAudit.groupedHidden && desktopAudit.declarativeOrder, `La portada móvil mostró accesos agrupados o perdió su contrato declarativo (${JSON.stringify(desktopAudit)})`);
    ensure(desktopAudit.twoColumns && desktopAudit.contained && desktopAudit.overlapPairs.length === 0, `Los iconos móviles se superponen, desbordan o no forman dos columnas (${JSON.stringify(desktopAudit)})`);

    const profileIcon = page.locator('.desktop-icon[data-program-name="recruiter-route"]');
    await page.locator('#start-button').tap();
    await page.locator('#menu-games').tap();
    const mobileGames = page.locator('.all-programs-menu');
    ensure(await mobileGames.locator('.all-programs-item:visible').count() === 3, 'Juegos no mostró tres accesos en móvil');
    const gameTargets = await mobileGames.locator('.all-programs-item:visible').evaluateAll((items) => items.map((item) => {
      const rect = item.getBoundingClientRect();
      return rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
    }));
    ensure(gameTargets.every(Boolean), 'Juegos tiene objetivos táctiles pequeños o fuera del viewport');
    await mobileGames.locator('[data-library-back]').tap();
    await page.locator('#menu-search').tap();
    await page.locator('#app-search-input').fill('busca');
    await mobileGames.locator('[data-program-name="minesweeper"]').tap();
    const mobileMinesweeper = page.locator('.window[data-window-id="minesweeper"]');
    await mobileMinesweeper.waitFor({ state: 'visible' });
    await mobileMinesweeper.locator('.close-btn').tap();
    await mobileMinesweeper.waitFor({ state: 'detached' });
    await profileIcon.tap();
    await page.locator('.window[data-window-id="recruiter-route"]').waitFor({ state: 'visible', timeout: 12000 });
    ensure(await page.locator('.window[data-window-id="recruiter-route"]').count() === 1, 'Un toque móvil no abrió el Perfil profesional');
    await page.evaluate(() => window.zarateXP.windowManager.closeWindow('recruiter-route'));

    const myComputerWindow = await openApp(page, 'my-computer');
    await myComputerWindow.locator('.maximize-btn').tap();
    await page.waitForTimeout(280);
    const mobileComputer = await myComputerWindow.evaluate((windowNode) => {
      const root = windowNode.querySelector('#mipc-window');
      const content = root.querySelector('.mipc-right-panel');
      const drive = root.querySelector('[data-mipc-entry="drive"]');
      const rect = drive.getBoundingClientRect();
      return {
        sidebarHidden: getComputedStyle(root.querySelector('.mipc-left-panel')).display === 'none',
        noHorizontalOverflow: content.scrollWidth <= content.clientWidth + 1,
        targetLargeEnough: rect.width >= 44 && rect.height >= 44
      };
    });
    ensure(mobileComputer.sidebarHidden && mobileComputer.noHorizontalOverflow && mobileComputer.targetLargeEnough, `Mi PC no quedó utilizable en móvil (${JSON.stringify(mobileComputer)})`);
    await myComputerWindow.locator('[data-mipc-entry="drive"]').tap();
    ensure(await myComputerWindow.locator('[data-mipc-kind="folder"]').count() === 2, 'El disco F: no mostró sus dos carpetas con toque móvil');
    await page.evaluate(() => window.zarateXP.windowManager.closeWindow('my-computer'));
    await myComputerWindow.waitFor({ state: 'detached' });

    const documentsWindow = await openApp(page, 'documents');
    ensure(await documentsWindow.locator('[data-documents-content]').getAttribute('data-view-mode') === 'list', 'Mis Documentos no eligió Lista como vista móvil inicial');
    ensure(await documentsWindow.locator('.xp-document-list-row').count() === 13, 'La lista móvil de Mis Documentos no mostró los 13 accesos');
    await documentsWindow.locator('[data-view-trigger]').click();
    await documentsWindow.locator('[data-view-choice="details"]').click();
    ensure(await documentsWindow.locator('.xp-documents-details-row').count() === 13, 'Detalles de Mis Documentos no mostró los 13 accesos');
    ensure(await page.evaluate(() => localStorage.getItem('zarateXP.documents.viewMode')) === 'details', 'Mis Documentos no guardó la vista elegida');
    await documentsWindow.locator('[data-view-trigger]').click();
    await documentsWindow.locator('[data-view-choice="list"]').click();
    const groups = documentsWindow.locator('[data-document-group]');
    ensure(await groups.count() === 3, 'Mis Documentos no expuso sus tres grupos');
    ensure(await documentsWindow.locator('[data-document-group="profile"] [data-doc-open="certificates"]').isVisible(), 'Certificados no quedó visible dentro de Perfil y credenciales');

    const spanishHeadings = await groups.locator('.xp-folder-group-title').allInnerTexts();
    ensure(spanishHeadings.join('|') === 'Perfil y credenciales|Proyectos y soluciones|Utilidades y demos', `Los grupos de Mis Documentos no tienen los títulos acordados (${spanishHeadings.join('|')})`);
    await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
    await page.waitForFunction(() => document.querySelector('[data-document-group="profile"] .xp-folder-group-title')?.textContent === 'Profile and credentials');
    const englishHeadings = await groups.locator('.xp-folder-group-title').allInnerTexts();
    ensure(englishHeadings.join('|') === 'Profile and credentials|Projects and solutions|Utilities and demos', `Los grupos de Mis Documentos no se tradujeron al inglés (${englishHeadings.join('|')})`);

    await documentsWindow.locator('[data-document-group="profile"] [data-doc-open="certificates"]').click();
    await page.locator('.window[data-window-id="certificates"] [data-certificates-root]').waitFor({ state: 'visible', timeout: 12000 });
    ensure(await page.locator('.window[data-window-id="certificates"] [data-certificate-id]').count() === 19, 'Certificados no abrió el catálogo completo desde Mis Documentos');

    ensure(await page.locator('#menu-certificates[data-program-name="certificates"]').count() === 1, 'Certificados dejó de estar disponible desde Inicio');
    ensure(await page.locator('.all-programs-item[data-program-name="minesweeper"]').count() === 1, 'Buscaminas dejó de estar disponible en Todos los programas');
    return `${viewport.width}x${viewport.height}`;
  } finally {
    await context.close();
  }
}

async function auditDesktopPositionPreservation(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => {
      try {
        localStorage.setItem('zarateXP_session', 'active');
        localStorage.setItem('zarateXP.desktopIconPositions.v2', JSON.stringify({
          __layout: { width: 1366, height: 738 },
          'recruiter-route': { x: 310, y: 120 }
        }));
      } catch (error) {
        // about:blank no expone localStorage; la inicializacion se repite al navegar.
      }
    });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.desktopManager), null, { timeout: 12000 });
    await page.evaluate(() => {
      localStorage.setItem('zarateXP.desktopIconPositions.v2', JSON.stringify({
        __layout: { width: 1366, height: 738 },
        'recruiter-route': { x: 310, y: 120 }
      }));
      window.zarateXP.desktopManager.applyIconPositions();
    });

    const desktopIcon = page.locator('.desktop-icon[data-program-name="recruiter-route"]');
    ensure(Math.round(await desktopIcon.evaluate((icon) => Number.parseFloat(icon.style.left))) === 310, 'El escritorio no restauró la posición guardada inicialmente');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => {
      const icon = document.querySelector('.desktop-icon[data-program-name="recruiter-route"]');
      return window.matchMedia('(max-width: 768px)').matches && Number.parseFloat(icon?.style.left) !== 310;
    });
    ensure(Math.round(await desktopIcon.evaluate((icon) => Number.parseFloat(icon.style.left))) !== 310, 'El escritorio móvil reutilizó una coordenada guardada de desktop');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => {
      const icon = document.querySelector('.desktop-icon[data-program-name="recruiter-route"]');
      return !window.matchMedia('(max-width: 768px)').matches
        && Number.parseFloat(icon?.style.left) > 310
        && Number.parseFloat(icon?.style.top) > 120;
    });
    const restored = await desktopIcon.evaluate((icon) => ({
      left: Number.parseFloat(icon.style.left),
      top: Number.parseFloat(icon.style.top)
    }));
    ensure(restored.left > 310 && restored.top > 120, `La posición desktop no se adaptó proporcionalmente al viewport mayor (${JSON.stringify(restored)})`);
    ensure(await page.locator('.desktop-icons > .desktop-icon:visible').count() === 17, 'El escritorio grande no restauró sus 17 accesos');
  } finally {
    await context.close();
  }
}

async function auditDesktopIconDensity(browser, baseUrl, viewport) {
  const context = await browser.newContext({ viewport });
  try {
    await context.addInitScript(() => {
      try {
        localStorage.setItem('zarateXP_session', 'active');
        localStorage.removeItem('zarateXP.desktopIconPositions.v2');
      } catch (error) {
        // about:blank no expone localStorage; se ejecuta otra vez al navegar.
      }
    });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.appManager?.windowManager)
      && getComputedStyle(document.querySelector('.desktop')).opacity === '1', null, { timeout: 12000 });
    await page.waitForTimeout(120);

    const audit = await page.evaluate(() => {
      const taskbar = document.querySelector('.taskbar').getBoundingClientRect();
      const icons = Array.from(document.querySelectorAll('.desktop-icons > .desktop-icon'))
        .filter((icon) => getComputedStyle(icon).display !== 'none')
        .map((icon) => ({ id: icon.dataset.programName, rect: icon.getBoundingClientRect() }));
      const overlaps = [];
      for (let leftIndex = 0; leftIndex < icons.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < icons.length; rightIndex += 1) {
          const left = icons[leftIndex];
          const right = icons[rightIndex];
          if (left.rect.left < right.rect.right && left.rect.right > right.rect.left
            && left.rect.top < right.rect.bottom && left.rect.bottom > right.rect.top) {
            overlaps.push(`${left.id}:${right.id}`);
          }
        }
      }
      const maxBottom = Math.max(...icons.map(({ rect }) => rect.bottom));
      return {
        count: icons.length,
        gap: taskbar.top - maxBottom,
        contained: icons.every(({ rect }) => rect.top >= 0 && rect.bottom <= taskbar.top + 1),
        overlaps
      };
    });

    ensure(audit.count === 17 && audit.contained && audit.overlaps.length === 0, `El escritorio ${viewport.width}x${viewport.height} perdió iconos, contención o separación (${JSON.stringify(audit)})`);
    ensure(audit.gap >= 8 && audit.gap <= 64, `El escritorio ${viewport.width}x${viewport.height} dejó un margen inferior incorrecto (${JSON.stringify(audit)})`);
    return `${viewport.width}x${viewport.height}`;
  } finally {
    await context.close();
  }
}

async function exerciseResponsiveDesktop(browser, baseUrl) {
  const viewports = [];
  for (const viewport of [{ width: 390, height: 844 }, { width: 430, height: 932 }]) {
    viewports.push(await auditMobileDesktopViewport(browser, baseUrl, viewport));
  }
  await auditDesktopPositionPreservation(browser, baseUrl);
  const desktopViewports = [];
  for (const viewport of [{ width: 1044, height: 1294 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
    desktopViewports.push(await auditDesktopIconDensity(browser, baseUrl, viewport));
  }
  return `Escritorio responsive: 10 accesos en ${viewports.join(', ')}, densidad XP en ${desktopViewports.join(', ')} y posiciones desktop adaptativas`;
}

async function exerciseDesktopActions(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.addInitScript(() => {
      try {
        localStorage.setItem('zarateXP_session', 'active');
      } catch (error) {
        // about:blank no expone localStorage; se inicializa al navegar.
      }
    });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.desktopManager && window.zarateXP?.appManager?.windowManager), null, { timeout: 12000 });

    ensure(await page.locator('.desktop-icon[data-program-name="control-panel"]').count() === 0, 'Panel de control continúa visible como icono del escritorio');

    await page.mouse.click(1200, 110);
    const contextMenu = page.locator('.xp-context-menu');
    await contextMenu.waitFor({ state: 'visible' });
    ensure(await contextMenu.getAttribute('data-context-scope') === 'desktop', 'El clic izquierdo no abrió las acciones del escritorio');
    for (const action of ['arrange', 'toggle-icons', 'refresh', 'reset-icons', 'documents', 'projects', 'personalize', 'properties']) {
      ensure(await contextMenu.locator(`[data-context-action="${action}"]`).isVisible(), `Falta la acción funcional ${action} en el escritorio`);
    }

    await contextMenu.locator('[data-context-action="refresh"]').click();
    ensure(await page.locator('.desktop').evaluate((desktop) => desktop.classList.contains('is-refreshing')), 'Actualizar no inició el redibujado visual del escritorio');
    ensure(await page.locator('.desktop-refresh-status').isVisible(), 'Actualizar no mostró un estado visible');
    await page.waitForFunction(() => document.querySelector('.desktop-refresh-status span')?.textContent === 'Escritorio actualizado');
    ensure(!(await page.locator('.desktop').evaluate((desktop) => desktop.classList.contains('is-refreshing'))), 'El estado de actualización no terminó');

    await page.mouse.click(1200, 110);
    await contextMenu.locator('[data-context-action="personalize"]').click();
    const controlPanel = page.locator('.window[data-window-id="control-panel"]');
    await controlPanel.waitFor({ state: 'visible' });
    ensure(await controlPanel.locator('.xp-wallpaper-option').count() === 3, 'Personalizar no mostró los tres fondos');

    await controlPanel.locator('.xp-wallpaper-option:has(input[name="wallpaper"][value="coast"])').click();
    await page.waitForFunction(() => document.querySelector('.desktop')?.classList.contains('wallpaper-coast'));
    let wallpaperState = await page.evaluate(() => ({
      settings: JSON.parse(localStorage.getItem('zarateXP.settings') || '{}'),
      background: getComputedStyle(document.querySelector('.desktop')).backgroundImage
    }));
    ensure(wallpaperState.settings.wallpaper === 'coast' && wallpaperState.background.includes('xp-coast.webp'), `Costa azul no se aplicó ni guardó (${JSON.stringify(wallpaperState)})`);

    await controlPanel.locator('.xp-wallpaper-option:has(input[name="wallpaper"][value="desert"])').click();
    await page.waitForFunction(() => document.querySelector('.desktop')?.classList.contains('wallpaper-desert'));
    wallpaperState = await page.evaluate(() => ({
      settings: JSON.parse(localStorage.getItem('zarateXP.settings') || '{}'),
      background: getComputedStyle(document.querySelector('.desktop')).backgroundImage
    }));
    ensure(wallpaperState.settings.wallpaper === 'desert' && wallpaperState.background.includes('xp-desert.webp'), `Desierto dorado no se aplicó ni guardó (${JSON.stringify(wallpaperState)})`);

    await page.evaluate(() => window.zarateXP.windowManager.closeWindow('control-panel'));
    await controlPanel.waitFor({ state: 'detached' });
    await page.mouse.click(1200, 110);
    await contextMenu.locator('[data-context-action="toggle-icons"]').click();
    await page.waitForFunction(() => document.body.classList.contains('xp-hide-desktop-icons'));
    ensure(await page.locator('.desktop-icons').getAttribute('aria-hidden') === 'true', 'Ocultar iconos no actualizó el estado accesible');

    await page.mouse.click(1200, 110);
    ensure((await contextMenu.locator('[data-context-label="toggle-icons"]').innerText()) === 'Mostrar iconos del escritorio', 'El menú no ofreció restaurar los iconos ocultos');
    await contextMenu.locator('[data-context-action="toggle-icons"]').click();
    await page.waitForFunction(() => !document.body.classList.contains('xp-hide-desktop-icons'));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => document.querySelector('.desktop')?.classList.contains('wallpaper-desert'));
    ensure(await page.locator('.desktop-icons').getAttribute('aria-hidden') === 'false', 'La visibilidad de iconos no persistió correctamente');

    await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
    await page.mouse.click(1200, 110);
    ensure((await contextMenu.locator('[data-context-action="personalize"]').innerText()) === 'Personalize...', 'Personalizar no se tradujo al inglés');

    await contextMenu.locator('[data-context-action="personalize"]').click();
    await controlPanel.waitFor({ state: 'visible' });
    await page.setViewportSize({ width: 390, height: 844 });
    const responsiveSettings = await controlPanel.evaluate((panel) => {
      const wallpaper = panel.querySelector('.xp-wallpaper-fieldset').getBoundingClientRect();
      const behavior = panel.querySelector('.xp-settings-grid fieldset:nth-of-type(3)').getBoundingClientRect();
      const options = panel.querySelector('.xp-wallpaper-options');
      const grid = panel.querySelector('.xp-settings-grid');
      return {
        groupsDoNotOverlap: wallpaper.bottom <= behavior.top + 1,
        galleryScrollsInside: options.scrollWidth > options.clientWidth,
        gridContained: grid.scrollWidth <= grid.clientWidth + 1,
        pageContained: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1
      };
    });
    ensure(responsiveSettings.groupsDoNotOverlap, `Personalizar superpuso sus grupos en móvil (${JSON.stringify(responsiveSettings)})`);
    ensure(responsiveSettings.galleryScrollsInside, `Los tres fondos no quedaron disponibles en la galería móvil (${JSON.stringify(responsiveSettings)})`);
    ensure(responsiveSettings.gridContained && responsiveSettings.pageContained, `Personalizar desbordó horizontalmente en móvil (${JSON.stringify(responsiveSettings)})`);

    return 'Escritorio: menú con clic izquierdo, redibujado, acciones, personalización, tres fondos y persistencia';
  } finally {
    await context.close();
  }
}

async function exerciseBootSkip(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    const startedAt = Date.now();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const skip = page.locator('#boot-skip');
    await skip.waitFor({ state: 'visible' });
    await skip.tap();
    await page.locator('#login-screen').waitFor({ state: 'visible', timeout: 3000 });
    ensure(Date.now() - startedAt < 3000, 'Omitir introducción no adelantó el acceso al login');
    await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
    ensure(await skip.textContent() === 'Skip intro', 'El botón para omitir la introducción no se tradujo al inglés');
    return 'Arranque: introducción omitible con toque, teclado e i18n';
  } finally {
    await context.close();
  }
}

async function exerciseMyComputer(page) {
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('es', { announce: false }));
  let appWindow = await openApp(page, 'my-computer');
  const root = appWindow.locator('#mipc-window');
  const initialText = await root.innerText();
  ensure(await root.locator('[data-mipc-entry="drive"]').count() === 1, 'Mi PC no mostró exactamente el Disco extraíble (F:)');
  ensure(await root.locator('[data-open-program]').count() === 0, 'Mi PC conservó extensiones de aplicaciones del portfolio');
  ensure(!/Full Stack \(C:\)|Automations \(N:\)|Games \(S:\)|Canvas Lab \(P:\)|Settings \(XP:\)/.test(initialText), 'Mi PC conservó unidades virtuales anteriores');

  const drive = root.locator('[data-mipc-entry="drive"]');
  await drive.click();
  ensure(await drive.getAttribute('aria-selected') === 'true', 'El clic simple no seleccionó el disco F:');
  ensure(await root.locator('[data-mipc-address]').innerText() === 'Mi PC', 'El clic simple abrió el disco cuando solo debía seleccionarlo');
  await drive.dblclick();
  ensure(await root.locator('[data-mipc-kind="folder"]').count() === 2, 'El disco F: no mostró Documentos y Fotos varias');
  ensure((await root.locator('[data-mipc-entry="documents"]').innerText()) === 'Documentos', 'F: no mostró la carpeta Documentos');
  ensure((await root.locator('[data-mipc-entry="photos"]').innerText()) === 'Fotos varias', 'F: no mostró la carpeta Fotos varias');

  await root.locator('[data-mipc-entry="documents"]').dblclick();
  ensure((await root.locator('.mipc-empty-state').innerText()) === 'Esta carpeta está vacía.', 'Documentos no mostró su estado vacío');
  ensure((await root.locator('[data-mipc-status]').innerText()) === '0 objetos', 'Documentos no actualizó la barra de estado');
  await root.locator('[data-mipc-action="back"]').click();
  ensure(await root.locator('[data-mipc-kind="folder"]').count() === 2, 'Atrás no regresó de Documentos a F:');
  await root.locator('[data-mipc-action="forward"]').click();
  ensure(await root.locator('.mipc-empty-state').isVisible(), 'Adelante no volvió a Documentos');
  await root.locator('[data-mipc-action="up"]').click();
  await root.locator('[data-mipc-entry="photos"]').dblclick();
  ensure((await root.locator('.mipc-empty-state').innerText()) === 'Esta carpeta está vacía.', 'Fotos varias no mostró su estado vacío');

  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
  await page.waitForFunction(() => document.querySelector('[data-window-id="my-computer"] .mipc-section-heading')?.textContent === 'Miscellaneous Pictures');
  ensure((await root.locator('.mipc-empty-state').innerText()) === 'This folder is empty.', 'Las carpetas vacías de Mi PC no se tradujeron al inglés');
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('es', { announce: false }));
  await page.waitForFunction(() => document.querySelector('[data-window-id="my-computer"] .mipc-section-heading')?.textContent === 'Fotos varias');

  await appWindow.locator('.maximize-btn').click();
  await page.waitForTimeout(280);
  const geometry = await appWindow.evaluate((windowNode) => {
    const rect = (selector) => windowNode.querySelector(selector).getBoundingClientRect();
    const windowRect = windowNode.getBoundingClientRect();
    const body = rect(':scope > .window-body');
    const appRoot = rect('#mipc-window');
    const main = rect('.mipc-main-content');
    const left = rect('.mipc-left-panel');
    const right = rect('.mipc-right-panel');
    return {
      windowBottom: windowRect.bottom,
      bodyBottom: body.bottom,
      rootBottom: appRoot.bottom,
      mainBottom: main.bottom,
      leftBottom: left.bottom,
      rightBottom: right.bottom,
      noPageOverflow: document.documentElement.scrollHeight <= document.documentElement.clientHeight + 1
    };
  });
  ensure(Math.abs(geometry.windowBottom - geometry.rootBottom) <= 1 && Math.abs(geometry.mainBottom - geometry.leftBottom) <= 1 && Math.abs(geometry.mainBottom - geometry.rightBottom) <= 1, `Mi PC no extendió sus paneles hasta el borde maximizado (${JSON.stringify(geometry)})`);
  ensure(geometry.noPageOverflow, `Mi PC maximizado generó scroll de página (${JSON.stringify(geometry)})`);

  const trayButton = page.locator('.tray-removable-button');
  ensure(await trayButton.isVisible(), 'El icono para expulsar F: no estaba visible en la bandeja');
  await trayButton.click();
  ensure(await trayButton.isHidden(), 'El icono de F: no desapareció de la bandeja tras expulsarlo');
  ensure(await root.locator('[data-mipc-entry="drive"]').count() === 0, 'F: siguió visible en Mi PC después de expulsarlo');
  ensure((await root.locator('[data-mipc-address]').innerText()) === 'Mi PC', 'Mi PC no regresó a la raíz tras expulsar F: desde una carpeta');
  const balloon = page.locator('.notification-balloon[role="status"]');
  await balloon.waitFor({ state: 'visible' });
  ensure((await balloon.innerText()).includes('Es seguro quitar el hardware'), 'La expulsión no mostró la confirmación XP');
  const balloonContained = await balloon.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const taskbarTop = document.querySelector('.taskbar').getBoundingClientRect().top;
    return rect.left >= 0 && rect.right <= window.innerWidth && rect.bottom <= taskbarTop;
  });
  ensure(balloonContained, 'La notificación de expulsión quedó fuera del viewport o sobre la taskbar');

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('my-computer'));
  await appWindow.waitFor({ state: 'detached' });
  appWindow = await openApp(page, 'my-computer');
  ensure(await appWindow.locator('[data-mipc-entry="drive"]').count() === 0, 'F: reapareció al cerrar y reabrir Mi PC en la misma sesión');
  ensure((await appWindow.locator('.mipc-empty-state').innerText()) === 'No hay dispositivos con almacenamiento extraíble.', 'Mi PC no explicó el estado posterior a la expulsión');
  return 'Mi PC: unidad F:, carpetas vacías, navegación, panel maximizado y expulsión XP bilingüe';
}

async function exerciseProjectExplorer(page) {
  const originalViewport = page.viewportSize();
  const appWindow = await openApp(page, 'projects');
  await appWindow.locator('#explorer-content .project-item').first().waitFor({ state: 'visible' });
  ensure(await appWindow.locator('#explorer-content .project-item').count() === 25, 'El Explorador no abrió con los 25 proyectos');

  const locationSelect = appWindow.locator('#project-location');
  const addressBeforeHover = await locationSelect.evaluate((select) => {
    const rect = select.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  });
  await locationSelect.hover({ position: { x: 20, y: 10 } });
  const addressAfterHover = await locationSelect.evaluate((select) => {
    const style = getComputedStyle(select);
    const rect = select.getBoundingClientRect();
    const bar = select.closest('.explorer-address-bar');
    return {
      width: rect.width,
      height: rect.height,
      repeat: style.backgroundRepeat,
      position: style.backgroundPosition,
      layers: (style.backgroundImage.match(/url\(/g) || []).length,
      noOverflow: bar.scrollWidth <= bar.clientWidth + 1
    };
  });
  ensure(addressAfterHover.repeat === 'no-repeat' && addressAfterHover.layers === 1 && /2px/.test(addressAfterHover.position), `La flecha de Dirección volvió a repetirse en hover (${JSON.stringify(addressAfterHover)})`);
  ensure(addressBeforeHover.width === addressAfterHover.width && addressBeforeHover.height === addressAfterHover.height && addressAfterHover.noOverflow, `La barra Dirección cambió de geometría o desbordó en hover (${JSON.stringify({ addressBeforeHover, addressAfterHover })})`);

  await appWindow.locator('[data-view-trigger]').click();
  await appWindow.locator('[data-view-choice="list"]').click();
  ensure(await appWindow.locator('#explorer-content .list-row').count() === 25, 'La vista Lista no mostró los 25 proyectos');
  await appWindow.locator('[data-view-trigger]').click();
  await appWindow.locator('[data-view-choice="details"]').click();
  ensure(await appWindow.locator('#explorer-content .details-row').count() === 25, 'La vista Detalles no mostró los 25 proyectos');
  ensure(await page.evaluate(() => localStorage.getItem('zarateXP.projects.viewMode')) === 'details', 'El Explorador no guardó la vista elegida');
  await appWindow.locator('[data-view-trigger]').click();
  await appWindow.locator('[data-view-choice="icons"]').click();

  await appWindow.locator('#project-location').selectOption('featured');
  await appWindow.locator('#address-go').click();
  await page.waitForFunction(() => document.querySelector('.window[data-window-id="projects"] #items-count')?.textContent === '9 elementos');
  ensure(await appWindow.locator('#explorer-content .project-item').count() === 9, 'Destacados no mostró los nueve proyectos curados');
  ensure(!(await appWindow.locator('#btn-back').isDisabled()) && !(await appWindow.locator('#btn-up').isDisabled()), 'La navegación no habilitó Atrás y Arriba');

  await appWindow.locator('#btn-back').click();
  await page.waitForFunction(() => document.querySelector('.window[data-window-id="projects"] #project-location')?.value === 'root');
  await appWindow.locator('#btn-forward').click();
  await page.waitForFunction(() => document.querySelector('.window[data-window-id="projects"] #project-location')?.value === 'featured');

  await appWindow.locator('#btn-search').click();
  const search = appWindow.locator('#project-search-input');
  await search.fill('Oracle');
  await page.waitForFunction(() => document.querySelectorAll('.window[data-window-id="projects"] #explorer-content .project-item').length >= 2);
  ensure(await appWindow.locator('#explorer-content .project-item').count() >= 2, 'La búsqueda global por tecnología no encontró proyectos Oracle');
  await search.fill('consulta-sin-resultados-xyz');
  await appWindow.locator('.project-empty-state').waitFor({ state: 'visible' });
  await appWindow.locator('#project-search-clear').click();

  await appWindow.locator('#project-location').selectOption('featured');
  await appWindow.locator('#address-go').click();
  await appWindow.locator('[data-project-id="auto-inbox"]').dblclick();
  const publicDetails = page.locator('.window[data-window-id="project-details-auto-inbox"]');
  await publicDetails.waitFor({ state: 'visible' });
  ensure((await publicDetails.innerText()).includes('revisión humana obligatoria'), 'Auto-Inbox no mostró su solución específica');
  ensure((await publicDetails.innerText()).includes('Repositorio open source'), 'Auto-Inbox no mostró evidencia verificable');

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-auto-inbox'));
  await publicDetails.waitFor({ state: 'detached' });
  await appWindow.locator('[data-project-id="forzatask"]').dblclick();
  const forzaDetails = page.locator('.window[data-window-id="project-details-forzatask"]');
  await forzaDetails.waitFor({ state: 'visible' });
  ensure((await forzaDetails.innerText()).includes('SPA React') && (await forzaDetails.innerText()).includes('CI verificada'), 'ForzaTask no mostró su arquitectura y evidencia específica');
  ensure(await forzaDetails.locator('.xp-project-showcase img').count() === 1, 'ForzaTask no mostró su banner optimizado');
  ensure(await forzaDetails.locator('[data-project-open-url="https://github.com/IAZARA/Forzatask_Gestion_de_Tareas"]').count() === 1, 'ForzaTask no enlazó el repositorio público');
  ensure((await forzaDetails.innerText()).includes('Ver repositorio') && !(await forzaDetails.innerText()).includes('Visitar sitio'), 'ForzaTask no distinguió repositorio de demo pública');

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-forzatask'));
  await forzaDetails.waitFor({ state: 'detached' });
  await appWindow.locator('[data-project-id="arana-web"]').dblclick();
  const aranaDetails = page.locator('.window[data-window-id="project-details-arana-web"]');
  await aranaDetails.waitFor({ state: 'visible' });
  ensure((await aranaDetails.innerText()).includes('cola human-in-the-loop') && (await aranaDetails.innerText()).includes('Protección SSRF'), 'Araña Web no mostró su solución y controles específicos');
  ensure(await aranaDetails.locator('.xp-project-showcase img').count() === 1, 'Araña Web no mostró su pipeline optimizado');
  ensure(await aranaDetails.locator('[data-project-open-url="https://github.com/IAZARA/Arana-web"]').count() === 1, 'Araña Web no enlazó el repositorio público');
  ensure((await aranaDetails.innerText()).includes('Ver repositorio') && !(await aranaDetails.innerText()).includes('Visitar sitio'), 'Araña Web no distinguió repositorio de demo pública');

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-arana-web'));
  await aranaDetails.waitFor({ state: 'detached' });
  await appWindow.locator('[data-project-id="art-redmine"]').dblclick();
  const artDetails = page.locator('.window[data-window-id="project-details-art-redmine"]');
  await artDetails.waitFor({ state: 'visible' });
  ensure((await artDetails.innerText()).includes('sincroniza Redmine'), 'ART Redmine no mostró su solución específica');
  ensure((await artDetails.innerText()).includes('Repositorio abierto con licencia MIT y documentación técnica'), 'Agente para Redmine no mostró evidencia verificable');
  ensure(await artDetails.locator('.xp-project-showcase img').count() === 1, 'ART Redmine no mostró su imagen de caso');
  ensure(await artDetails.locator('[data-project-open-url="https://github.com/IAZARA/Agente-para-Redmine"]').count() === 1, 'Agente para Redmine no enlazó el repositorio público');

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-art-redmine'));
  await artDetails.waitFor({ state: 'detached' });
  await appWindow.locator('[data-project-id="cufre"]').dblclick();
  const privateDetails = page.locator('.window[data-window-id="project-details-cufre"]');
  await privateDetails.waitFor({ state: 'visible' });
  ensure((await privateDetails.innerText()).includes('Caso documentado, repositorio no público.'), 'CUFRE no explicó correctamente la ausencia de repositorio público');

  await page.evaluate(() => {
    window.zarateXP.windowManager.closeWindow('project-details-cufre');
    window.zarateXP.i18nManager.setLocale('en', { announce: false });
  });
  await privateDetails.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelector('.window[data-window-id="projects"] .search-panel-title')?.textContent === 'Search projects');
  await page.waitForTimeout(360);
  ensure(await privateDetails.count() === 0, 'Una ficha de proyecto cerrada reapareció al cambiar el idioma');
  await appWindow.locator('[data-project-id="art-redmine"]').dblclick();
  const englishDetails = page.locator('.window[data-window-id="project-details-art-redmine"]');
  await englishDetails.waitFor({ state: 'visible' });
  ensure((await englishDetails.innerText()).includes('Role and contribution:'), 'La ficha de proyecto no tradujo su estructura al inglés');
  ensure((await englishDetails.innerText()).includes('requires human validation'), 'ART Redmine no utilizó su contenido inglés');
  ensure((await englishDetails.innerText()).includes('Redmine Agent - Details'), 'Agente para Redmine no tradujo su nombre al inglés');
  ensure((await englishDetails.innerText()).includes('Open source (MIT)'), 'Agente para Redmine no tradujo su estado al inglés');
  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-art-redmine'));
  await englishDetails.waitFor({ state: 'detached' });
  await appWindow.locator('[data-project-id="forzatask"]').dblclick();
  const englishForzaDetails = page.locator('.window[data-window-id="project-details-forzatask"]');
  await englishForzaDetails.waitFor({ state: 'visible' });
  ensure((await englishForzaDetails.innerText()).includes('shared operational view'), 'ForzaTask no utilizó su caso en inglés');
  ensure((await englishForzaDetails.innerText()).includes('View repository'), 'ForzaTask no tradujo la acción del repositorio');
  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-forzatask'));
  await englishForzaDetails.waitFor({ state: 'detached' });
  await appWindow.locator('[data-project-id="arana-web"]').dblclick();
  const englishAranaDetails = page.locator('.window[data-window-id="project-details-arana-web"]');
  await englishAranaDetails.waitFor({ state: 'visible' });
  ensure((await englishAranaDetails.innerText()).includes('human-in-the-loop queue'), 'Araña Web no utilizó su caso en inglés');
  ensure((await englishAranaDetails.innerText()).includes('Web monitoring with extraction'), 'Araña Web no tradujo su descripción');
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('es', { announce: false }));
  await page.waitForFunction(() => document.querySelector('.window[data-window-id="project-details-arana-web"]')?.textContent.includes('cola human-in-the-loop'));
  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('project-details-arana-web'));
  await englishAranaDetails.waitFor({ state: 'detached' });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(180);
  const mobileToolbar = await appWindow.evaluate((windowNode) => {
    const toolbar = windowNode.querySelector('.explorer-toolbar').getBoundingClientRect();
    const controls = ['#btn-back', '#btn-forward', '#btn-up', '#btn-search', '#btn-folders', '#btn-views']
      .map((selector) => windowNode.querySelector(selector)?.getBoundingClientRect())
      .filter(Boolean);
    const overlaps = controls.some((left, leftIndex) => controls.some((right, rightIndex) => rightIndex > leftIndex
      && left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top));
    return {
      contained: controls.every((rect) => rect.left >= toolbar.left - 1 && rect.right <= toolbar.right + 1),
      sameLine: controls.every((rect) => Math.abs(rect.top - controls[0].top) < 2),
      overlaps
    };
  });
  ensure(mobileToolbar.contained && mobileToolbar.sameLine && !mobileToolbar.overlaps, `La barra móvil de Proyectos se superpone o recorta (${JSON.stringify(mobileToolbar)})`);
  await appWindow.locator('[data-view-trigger]').click();
  ensure(await appWindow.locator('[data-view-choice="list"]').isVisible(), 'El menú Vistas no quedó accesible en móvil');
  await appWindow.locator('[data-view-choice="list"]').click();
  ensure(await appWindow.locator('#explorer-content .list-row').count() > 0, 'La vista Lista no renderizó filas en móvil');
  await page.setViewportSize(originalViewport);
  return 'Proyectos: destacados, búsqueda global, historial, tres vistas, toolbar móvil, teclado y evidencia específica';
}

async function exerciseStartMenuAndPaint(page) {
  await page.locator('#start-button').click();
  const startMenu = page.locator('.startmenu');
  await startMenu.waitFor({ state: 'visible' });
  const xpChrome = await page.evaluate(() => {
    const bar = document.querySelector('.taskbar').getBoundingClientRect();
    const start = getComputedStyle(document.getElementById('start-button'));
    return {
      fullWidth: Math.abs(bar.left) < 1 && Math.abs(bar.right - innerWidth) < 1,
      dockRemoved: !document.querySelector('link[href*="ios-shell"]'),
      classicFont: start.fontFamily.includes('Tahoma'),
      greenStart: start.backgroundImage.includes('81, 140, 42')
    };
  });
  ensure(Object.values(xpChrome).every(Boolean), `Se perdió la identidad de Windows XP (${JSON.stringify(xpChrome)})`);
  const primaryPrograms = await startMenu.locator('.menu-item[data-program-name]').evaluateAll((items) => items.map((item) => item.dataset.programName));
  ensure(primaryPrograms.join(',') === 'recruiter-route,projects,resume,certificates,contact,documents,paint,api-center,n8n-flows,my-computer,control-panel', `Inicio no conserva el orden equilibrado (${primaryPrograms.join(',')})`);

  await page.locator('#menu-games').click();
  const gamesMenu = page.locator('.all-programs-menu');
  ensure(await gamesMenu.locator('.all-programs-item:visible').count() === 3, 'Juegos no agrupó Buscaminas, Solitario y Pinball');
  await gamesMenu.locator('[data-program-name="solitaire"]').click();
  const solitaireWindow = page.locator('.window[data-window-id="solitaire"]');
  await solitaireWindow.waitFor({ state: 'visible' });
  await solitaireWindow.locator('.minimize-btn').click();
  await solitaireWindow.waitFor({ state: 'hidden' });
  await page.keyboard.press('Control+k');
  const search = page.locator('#app-search-input');
  await search.fill('solitario');
  ensure(await gamesMenu.locator('.all-programs-item:visible').count() === 1, 'La búsqueda duplica resultados recientes');
  await search.press('Enter');
  await solitaireWindow.waitFor({ state: 'visible' });
  ensure(await solitaireWindow.count() === 1, 'Reabrir un programa minimizado duplicó la ventana');
  ensure((await page.evaluate(() => JSON.parse(localStorage.getItem('zarateXP.recentApps.v1') || '[]'))).includes('solitaire'), 'Los recientes no se guardaron');
  await waitForWindowAnimation(page, 'solitaire');
  await solitaireWindow.locator('.close-btn').click();
  await solitaireWindow.waitFor({ state: 'detached' });
  await page.keyboard.press('Control+k');
  await search.fill('zzznoprograma');
  ensure(await gamesMenu.locator('.app-search-empty').isVisible(), 'La búsqueda vacía no informa el resultado');
  await page.keyboard.press('Escape');
  ensure(await startMenu.getAttribute('aria-hidden') === 'false', 'Escape cerró Inicio en lugar del submenú');

  await page.locator('#menu-all-programs').click();
  const catalogue = page.locator('.all-programs-menu');
  await catalogue.waitFor({ state: 'visible' });
  ensure(await catalogue.locator('.all-programs-group').count() === 6, 'Todos los programas no presenta sus seis grupos');
  ensure(await catalogue.getAttribute('aria-hidden') === 'false', 'Todos los programas no comunica su estado abierto');
  await page.waitForFunction(() => document.activeElement?.classList.contains('all-programs-item'));
  await page.keyboard.press('ArrowDown');
  ensure(await catalogue.locator('.all-programs-item:focus').count() === 1, 'La navegación por teclado no mueve el foco en Todos los programas');

  await page.evaluate(() => window.__zarateXPI18nManager?.setLocale('en', { announce: false }));
  await page.waitForFunction(() => document.querySelector('[data-program-group="profile"] h2')?.textContent.trim() === 'Profile and career');
  await page.evaluate(() => window.__zarateXPI18nManager?.setLocale('es', { announce: false }));
  await page.keyboard.press('Escape');
  ensure(await catalogue.getAttribute('aria-hidden') === 'true', 'Escape no cerró Todos los programas');

  if (!(await startMenu.evaluate((menu) => menu.classList.contains('show')))) await page.locator('#start-button').click();
  await startMenu.waitFor({ state: 'visible' });
  await page.waitForTimeout(220);
  await page.locator('#menu-paint').click();
  const appWindow = page.locator('#windows-container .window[data-window-id="paint"]');
  await appWindow.waitFor({ state: 'visible', timeout: 12000 });
  const rootNode = appWindow.locator('[data-paint-root]');
  await page.waitForFunction(() => Boolean(document.querySelector('[data-paint-root]')?._paintXP), null, { timeout: 12000 });

  const controlLayout = await rootNode.evaluate((root) => ({
    tools: Array.from(root.querySelectorAll('[data-tool]')).map((button) => button.offsetWidth),
    colors: Array.from(root.querySelectorAll('.xp-paint-color')).map((button) => button.offsetWidth)
  }));
  ensure(controlLayout.tools.every((width) => width >= 22.5 && width <= 26), `Las herramientas de Paint están deformadas (${controlLayout.tools.join(',')})`);
  ensure(controlLayout.colors.length === 24 && controlLayout.colors.every((width) => width >= 18 && width <= 21), `La paleta de Paint está deformada o incompleta (${controlLayout.colors.join(',')})`);

  await rootNode.locator('[data-color="#ed1c24"]').click();
  const canvas = rootNode.locator('#paintCanvas');
  const bounds = await canvas.boundingBox();
  ensure(Boolean(bounds), 'El lienzo de Paint no tiene dimensiones');
  await page.mouse.move(bounds.x + 35, bounds.y + 35);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 130, bounds.y + 90, { steps: 8 });
  await page.mouse.up();
  const changedPixels = await canvas.evaluate((node) => {
    const data = node.getContext('2d').getImageData(0, 0, node.width, node.height).data;
    let changed = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index] !== 255 || data[index + 1] !== 255 || data[index + 2] !== 255) changed += 1;
    }
    return changed;
  });
  ensure(changedPixels > 20, 'El lápiz de Paint no modificó el lienzo');
  await rootNode.locator('[data-paint-command="undo"]').click();
  const afterUndo = await canvas.evaluate((node) => Array.from(node.getContext('2d').getImageData(0, 0, node.width, node.height).data).some((value, index) => index % 4 !== 3 && value !== 255));
  ensure(!afterUndo, 'Deshacer no restauró el lienzo');
  await rootNode.locator('[data-paint-command="redo"]').click();
  ensure(!(await rootNode.locator('[data-paint-command="undo"]').isDisabled()), 'Rehacer no restauró el historial de Paint');

  await rootNode.locator('[data-tool="text"]').click();
  await canvas.click({ position: { x: 190, y: 110 } });
  await rootNode.locator('[data-paint-text-input]').fill('ZarateXP');
  await rootNode.locator('[data-paint-text-apply]').click();
  await page.waitForFunction(() => document.querySelector('[data-paint-status]')?.textContent === 'Texto insertado');

  await rootNode.locator('[data-paint-file]').setInputFiles(path.join(root, 'assets/images/hd-icons/paint-xp.png'));
  await page.waitForFunction(() => document.querySelector('[data-paint-status]')?.textContent === 'Imagen importada');
  const downloadPromise = page.waitForEvent('download');
  await rootNode.locator('[data-paint-command="download"]').click();
  const download = await downloadPromise;
  ensure(download.suggestedFilename() === 'zaratexp-paint.png', 'Paint no descargó el PNG esperado');
  await page.waitForFunction(() => Boolean(localStorage.getItem('zarateXP.paint.draft.v1')));

  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await rootNode.evaluate((root) => {
    const canvasNode = root.querySelector('#paintCanvas');
    const wrap = root.querySelector('.xp-paint-canvas-wrap');
    const tool = root.querySelector('[data-tool]');
    return {
      canvasWidth: canvasNode.getBoundingClientRect().width,
      wrapWidth: wrap.getBoundingClientRect().width,
      toolWidth: tool.getBoundingClientRect().width,
      paletteVisible: root.querySelector('.xp-paint-palette').getBoundingClientRect().height > 40
    };
  });
  ensure(mobile.canvasWidth <= mobile.wrapWidth && mobile.toolWidth >= 34 && mobile.paletteVisible, `Paint no se adaptó al celular (${JSON.stringify(mobile)})`);
  await page.setViewportSize(originalViewport);
  return 'Inicio: catálogo agrupado y accesible; Paint: dibujo, historial, texto, importación, descarga, borrador y móvil';
}

async function exerciseCertificates(page) {
  const originalViewport = page.viewportSize();
  let appWindow = await openApp(page, 'certificates');
  // Contacto se abrió justo antes: su foco diferido no debe traerla al frente.
  await page.waitForTimeout(700);
  const activeAfterOpen = await page.evaluate(() => window.zarateXP.appManager.windowManager.activeWindow);
  ensure(activeAfterOpen === 'certificates', `Otra ventana le robó el foco a Certificados (${activeAfterOpen})`);
  const root = appWindow.locator('[data-certificates-root]');
  await root.locator('[data-certificate-preview]').waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const image = document.querySelector('.window[data-window-id="certificates"] [data-certificate-preview]');
    return image?.complete && image.naturalWidth > 0;
  });

  const initial = await root.evaluate((rootNode) => ({
    items: rootNode.querySelectorAll('[data-certificate-id]').length,
    selected: rootNode.querySelectorAll('[data-certificate-id][aria-selected="true"]').length,
    filters: rootNode.querySelectorAll('[data-certificate-filter]').length,
    selectedId: rootNode.querySelector('[data-certificate-id][aria-selected="true"]')?.dataset.certificateId,
    source: rootNode.querySelector('[data-certificate-source]')?.getAttribute('href'),
    verification: rootNode.querySelector('[data-certificate-verification]')?.getAttribute('href'),
    previewLoaded: rootNode.querySelector('[data-certificate-preview]')?.naturalWidth > 0
  }));
  ensure(initial.items === 19 && initial.selected === 1 && initial.filters === 6, `Certificados no expuso el catálogo completo (${JSON.stringify(initial)})`);
  ensure(initial.selectedId === 'langchain-introduction-to-deep-agents', 'El catálogo no abrió con la credencial más reciente');
  ensure(initial.previewLoaded && /langchain-introduction-to-deep-agents\.pdf/.test(initial.source || ''), 'LangChain no cargó su certificado original');
  ensure(!initial.verification && await root.locator('[data-certificate-verification]').isHidden(), 'LangChain mostró un enlace de verificación no documentado');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    root.locator('[data-certificate-download]').click()
  ]);
  ensure(download.suggestedFilename() === 'langchain-introduction-to-deep-agents.pdf' && await download.failure() === null, 'El PDF original de LangChain no se descargó correctamente');
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
  ensure((await root.locator('[data-certificate-type]').innerText()) === 'Course completed, certificate ID yckr0bzmfg', 'LangChain no tradujo la credencial al inglés');
  ensure((await root.locator('[data-certificate-document]').innerText()) === 'Original PDF certificate from LangChain Academy', 'LangChain no tradujo la descripción del documento');
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('es', { announce: false }));

  await root.locator('[data-certificate-id="nvidia-nca-ai-infrastructure-operations"]').click();
  ensure((await root.locator('[data-certificate-source]').getAttribute('href'))?.includes('nvidia-nca-ai-infrastructure-operations.png'), 'NVIDIA NCA-AIIO no cargó su insignia original');
  ensure((await root.locator('[data-certificate-verification]').getAttribute('href'))?.includes('c0da60b9-7197-4785-8972-1ae9baf2f331'), 'NVIDIA NCA-AIIO no conserva su enlace público de Credly');
  ensure((await root.locator('[data-certificate-verification]').innerText()) === 'Verificar en Credly', 'NVIDIA NCA-AIIO no identifica a Credly');

  await root.locator('[data-certificate-filter="featured"]').click();
  ensure(await root.locator('[data-certificate-id]:visible').count() === 7, 'Destacados no mostró sus 7 credenciales curadas');
  const claudeVerificationCases = [
    ['claude-code-101', 'e759d3c0-b384-4295-ae87-8dd66724db6f'],
    ['claude-ai-capabilities-limitations', 'a410f5a6-bede-48ad-9128-720a1f6802a3']
  ];
  for (const [id, token] of claudeVerificationCases) {
    await root.locator(`[data-certificate-id="${id}"]`).click();
    ensure((await root.locator('[data-certificate-verification]').getAttribute('href'))?.includes(token), `La insignia ${id} no conserva su enlace Claude Academy correcto`);
    ensure((await root.locator('[data-certificate-verification]').innerText()) === 'Verificar en Claude Academy', `La insignia ${id} no identifica a Claude Academy`);
  }

  await root.locator('[data-certificate-filter="ai-data"]').click();
  ensure(await root.locator('[data-certificate-id]:visible').count() === 10, 'El filtro IA, Datos y Dev no mostró sus 10 credenciales');
  await root.locator('[data-certificate-id="simplilearn-rag-for-beginners"]').click();
  ensure((await root.locator('[data-certificate-source]').getAttribute('href'))?.includes('simplilearn-rag-for-beginners.jpg'), 'Simplilearn RAG no cargó su certificado original');
  ensure((await root.locator('[data-certificate-verification]').getAttribute('href'))?.includes('skillup-certificate-landing?token='), 'Simplilearn RAG no conserva su enlace público de verificación');
  ensure((await root.locator('[data-certificate-verification]').innerText()) === 'Verificar en Simplilearn', 'Simplilearn RAG no identifica a Simplilearn');
  const sapVerificationCases = [
    ['sap-ai-fundamentals', 'xobal-hikug-nesog-guvap-kunuh'],
    ['sap-introducing-joule', 'xysag-gibyv-podal-sebyf-musuk'],
    ['sap-sports-one-medical', 'xurig-fovyr-ripig-vacov-hidal']
  ];
  for (const [id, token] of sapVerificationCases) {
    await root.locator(`[data-certificate-id="${id}"]`).click();
    ensure((await root.locator('[data-certificate-verification]').getAttribute('href'))?.includes(token), `La insignia ${id} no conserva su enlace SAP correcto`);
    ensure((await root.locator('[data-certificate-verification]').innerText()) === 'Verificar en SAP Learning', `La insignia ${id} no identifica a SAP Learning`);
  }

  await root.locator('[data-certificate-filter="gis"]').click();
  const visibleGis = await root.locator('[data-certificate-id]:visible').count();
  ensure(visibleGis === 6, `El filtro GIS mostró ${visibleGis}/6 credenciales`);
  await root.locator('[data-certificate-id="arcgis-experience-builder"]').click();
  ensure((await root.locator('[data-certificate-source]').getAttribute('href'))?.includes('#page=5'), 'Experience Builder no abre la página correcta del PDF ArcGIS');
  ensure(await root.locator('[data-certificate-verification]').isHidden(), 'Una credencial ArcGIS mostró un enlace de verificación Coursera incorrecto');

  await root.locator('[data-certificate-filter="security"]').click();
  ensure(await root.locator('[data-certificate-id]:visible').count() === 2, 'El filtro Seguridad no mostró ASIS y UNODC');
  await root.locator('[data-certificate-id="asis-security-defense"]').click();
  ensure((await root.locator('[data-certificate-source]').getAttribute('href'))?.includes('asis-security-defense-virtuality.png'), 'ASIS no abrió su certificado original');
  await root.locator('[data-certificate-id="unodc-online-terrorism-investigation"]').click();
  ensure((await root.locator('[data-certificate-source]').getAttribute('href'))?.includes('unodc-online-terrorism-investigation-workshop.png'), 'UNODC no abrió su certificado original');

  await root.locator('[data-certificate-filter="management"]').click();
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
  await page.waitForFunction(() => document.querySelector('.window[data-window-id="certificates"] [data-certificate-title]')?.textContent === 'Foundations of Project Management');
  const english = await root.evaluate((rootNode) => ({
    title: rootNode.querySelector('[data-certificate-title]')?.textContent,
    action: rootNode.querySelector('[data-certificate-source]')?.textContent,
    category: rootNode.querySelector('[data-certificate-category-label]')?.textContent
  }));
  ensure(english.title === 'Foundations of Project Management' && english.action === 'View original document' && english.category === 'Project Management', `La vista inglesa de certificados quedó incompleta (${JSON.stringify(english)})`);
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('es', { announce: false }));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const node = document.querySelector('.window[data-window-id="certificates"]');
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    const taskbar = document.querySelector('.taskbar')?.getBoundingClientRect();
    return rect.left >= 7
      && rect.right <= window.innerWidth - 7
      && rect.top >= 7
      && rect.bottom <= (taskbar?.top || window.innerHeight) - 7;
  });
  const resizedWindow = await appWindow.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  });
  ensure(resizedWindow.left >= 7 && resizedWindow.right <= 383, `La ventana abierta quedó recortada al pasar a móvil (${JSON.stringify(resizedWindow)})`);
  await page.setViewportSize(originalViewport);

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('certificates'));
  await appWindow.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 740 });
  appWindow = await openApp(page, 'certificates');
  await waitForWindowAnimation(page, 'certificates');
  const mobileRoot = appWindow.locator('[data-certificates-root]');
  await mobileRoot.locator('[data-certificate-preview]').waitFor({ state: 'visible' });
  await mobileRoot.locator('[data-certificate-filter="security"]').click();
  await mobileRoot.locator('[data-certificate-id="asis-security-defense"]').click();
  await page.waitForFunction(() => {
    const detail = document.querySelector('.window[data-window-id="certificates"] [data-certificate-detail]');
    return detail && detail.getAnimations({ subtree: true }).every((animation) => animation.playState === 'finished');
  });
  const mobile = await mobileRoot.evaluate((rootNode) => {
    const appRect = rootNode.getBoundingClientRect();
    const filters = rootNode.querySelector('.xp-certificate-filters');
    const list = rootNode.querySelector('.xp-certificate-list');
    const detail = rootNode.querySelector('[data-certificate-detail]');
    const preview = rootNode.querySelector('[data-certificate-preview]');
    const caption = rootNode.querySelector('.xp-certificate-preview figcaption');
    const actions = Array.from(rootNode.querySelectorAll('.xp-certificate-actions a:not([hidden])'));
    const visibleItems = Array.from(rootNode.querySelectorAll('[data-certificate-id]'))
      .filter((item) => getComputedStyle(item).display !== 'none');
    const previewRect = preview.getBoundingClientRect();
    const captionRect = caption.getBoundingClientRect();
    const detailRect = detail.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();
    const cardsContained = visibleItems.every((item) => {
      const itemRect = item.getBoundingClientRect();
      const copyRect = item.querySelector('.xp-certificate-item-copy').getBoundingClientRect();
      return itemRect.top >= listRect.top - 1
        && itemRect.bottom <= listRect.bottom + 1
        && copyRect.top >= itemRect.top - 1
        && copyRect.bottom <= itemRect.bottom + 1
        && getComputedStyle(item).overflow === 'hidden';
    });
    return {
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      appContained: appRect.left >= -1 && appRect.right <= window.innerWidth + 1,
      appRect: { left: appRect.left, right: appRect.right, width: appRect.width, viewport: window.innerWidth },
      filtersScrollable: filters.scrollWidth >= filters.clientWidth,
      securityCards: visibleItems.length,
      cardsContained,
      listSeparated: listRect.bottom <= detailRect.top + 1,
      previewContained: previewRect.left >= detailRect.left - 1 && previewRect.right <= detailRect.right + 1,
      captionSeparated: previewRect.bottom <= captionRect.top + 0.5 && captionRect.height >= 23.5,
      actionsReachable: actions.every((action) => action.getBoundingClientRect().height >= 39.5)
    };
  });
  ensure(mobile.noPageOverflow
    && mobile.appContained
    && mobile.filtersScrollable
    && mobile.securityCards === 2
    && mobile.cardsContained
    && mobile.listSeparated
    && mobile.previewContained
    && mobile.captionSeparated
    && mobile.actionsReachable, `Certificados no se adaptó al viewport móvil (${JSON.stringify(mobile)})`);

  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('certificates'));
  await appWindow.waitFor({ state: 'detached' });
  await page.setViewportSize(originalViewport);
  await openApp(page, 'certificates');
  return 'Certificados: 19 credenciales, PDF LangChain, destacados, enlaces NVIDIA/Simplilearn/Claude/SAP, traducción y layout móvil';
}

async function exerciseGitHubActivity(page) {
  const originalViewport = page.viewportSize();
  const recruiterWindow = await openApp(page, 'recruiter-route');
  const summary = recruiterWindow.locator('[data-github-activity-summary]');
  await summary.locator('.xp-gh-day').first().waitFor({ state: 'visible', timeout: 12000 });
  const compact = await summary.evaluate((node) => ({
    metrics: node.querySelectorAll('.xp-gh-summary-metrics > div').length,
    days: node.querySelectorAll('.xp-gh-day').length,
    active: node.querySelectorAll('.xp-gh-day:not(.level-0)').length,
    text: node.textContent
  }));
  const fixtureDays = githubActivityFixture.weeks.flatMap((week) => week.days).length;
  ensure(compact.metrics === 3 && compact.days === fixtureDays && compact.active > 0, `El resumen profesional de GitHub no mostró el año completo (${JSON.stringify(compact)})`);
  ensure(compact.text.includes(String(githubActivityFixture.summary.totalContributions)), 'El resumen profesional no refleja el snapshot versionado');
  ensure(compact.text.includes('conteos anónimos'), 'El resumen profesional no explica la anonimización de actividad privada');

  await recruiterWindow.locator('[data-route-app="github-activity"]').last().click();
  const appWindow = page.locator('#windows-container .window[data-window-id="github-activity"]');
  await appWindow.waitFor({ state: 'visible', timeout: 12000 });
  const appRoot = appWindow.locator('[data-github-activity-root]');
  await appRoot.locator('.xp-gh-day').first().waitFor({ state: 'visible', timeout: 12000 });
  const full = await appRoot.evaluate((node) => ({
    metrics: node.querySelectorAll('.xp-gh-app-metrics > div').length,
    days: node.querySelectorAll('.xp-gh-days .xp-gh-day').length,
    active: node.querySelectorAll('.xp-gh-days .xp-gh-day:not(.level-0)').length,
    profile: node.querySelector('.xp-gh-app-header a')?.getAttribute('href')
  }));
  ensure(full.metrics === 4 && full.days === fixtureDays && full.active > 0, `La aplicación GitHub no renderizó el año completo (${JSON.stringify(full)})`);
  ensure(full.profile === 'https://github.com/IAZARA', 'La aplicación GitHub no enlaza al perfil público correcto');
  const privacyNote = await appRoot.locator('.xp-gh-app-note').innerText();
  ensure(privacyNote.includes('repositorios privados') && privacyNote.includes('conteos anónimos') && !privacyNote.includes('548'), 'La aplicación GitHub no protege correctamente la actividad privada');

  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.window[data-window-id="github-activity"] .xp-gh-app-metrics span')).some((node) => node.textContent === 'Contributions'));
  ensure(await appRoot.getByText('Open GitHub profile', { exact: true }).count() === 1, 'La aplicación GitHub no tradujo su acción principal al inglés');
  ensure((await appRoot.locator('.xp-gh-app-note').innerText()).includes('Private repository activity is included only as anonymous counts'), 'La nota de privacidad de GitHub no se tradujo al inglés');
  await page.evaluate(() => window.zarateXP.i18nManager.setLocale('es', { announce: false }));

  for (const viewport of [{ width: 390, height: 844 }, { width: 430, height: 932 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const mobile = await appWindow.evaluate((windowNode) => {
      const rect = windowNode.getBoundingClientRect();
      const taskbarTop = document.querySelector('.taskbar')?.getBoundingClientRect().top || window.innerHeight;
      const calendar = windowNode.querySelector('.xp-gh-calendar-scroll');
      const metrics = Array.from(windowNode.querySelectorAll('.xp-gh-app-metrics > div')).map((node) => node.getBoundingClientRect());
      const scrollMax = calendar.scrollWidth - calendar.clientWidth;
      return {
        contained: rect.left >= 7 && rect.right <= window.innerWidth - 7 && rect.top >= 7 && rect.bottom <= taskbarTop - 7,
        calendarScrollable: scrollMax > 0,
        latestWeeksVisible: scrollMax <= 1 || calendar.scrollLeft >= scrollMax - 2,
        twoColumns: metrics.length === 4 && Math.abs(metrics[0].top - metrics[1].top) < 2 && metrics[2].top > metrics[0].top,
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    });
    ensure(mobile.contained && mobile.calendarScrollable && mobile.latestWeeksVisible && mobile.twoColumns && !mobile.pageOverflow, `La actividad GitHub no se adaptó a ${viewport.width}x${viewport.height} (${JSON.stringify(mobile)})`);
  }
  await page.setViewportSize(originalViewport);
  return `GitHub: snapshot de ${fixtureDays} días, resumen anual, privacidad ES/EN y calendario móvil reciente en 390/430 px`;
}

async function exerciseRejectedGitHubActivity(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  const page = await context.newPage();
  await page.route('**/assets/data/github-activity.json*', (route) => jsonRoute(route, lowGitHubActivityFixture));
  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('zarateXP_session', 'active'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.appManager?.windowManager), null, { timeout: 12000 });

    const recruiterWindow = await openApp(page, 'recruiter-route');
    const recruiterSection = recruiterWindow.locator('.xp-fde-github');
    await recruiterSection.waitFor({ state: 'hidden', timeout: 12000 });
    ensure(await recruiterSection.getAttribute('hidden') !== null, 'El resumen profesional no se ocultó ante un total inferior a 750');

    const appWindow = await openApp(page, 'github-activity');
    const error = appWindow.locator('.xp-gh-error');
    await error.waitFor({ state: 'visible', timeout: 12000 });
    ensure((await error.innerText()).includes('El calendario se ocultó'), 'La aplicación GitHub no explicó el rechazo del snapshot incompleto');

    await page.evaluate(() => window.zarateXP.i18nManager.setLocale('en', { announce: false }));
    await error.getByText(/The calendar is hidden until a complete, verifiable sync is available\./).waitFor({ state: 'visible' });
    const contained = await appWindow.evaluate((windowNode) => {
      const rect = windowNode.getBoundingClientRect();
      const taskbarTop = document.querySelector('.taskbar')?.getBoundingClientRect().top || window.innerHeight;
      return rect.left >= 7 && rect.right <= window.innerWidth - 7 && rect.top >= 7 && rect.bottom <= taskbarTop - 7;
    });
    ensure(contained, 'El fallback de actividad GitHub quedó fuera del viewport 430x932');
    return 'GitHub: snapshot de 722 rechazado, resumen oculto y fallback ES/EN contenido en 430x932';
  } finally {
    await context.close();
  }
}

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForWindowAnimation(page, appId) {
  await page.waitForFunction((id) => {
    const windowNode = document.querySelector(`.window[data-window-id="${id}"]`);
    if (!windowNode) return false;
    const transform = getComputedStyle(windowNode).transform;
    if (transform === 'none') return true;
    const matrix = new DOMMatrixReadOnly(transform);
    return Math.abs(matrix.a - 1) < 0.001 && Math.abs(matrix.d - 1) < 0.001;
  }, appId, { timeout: 5000 });
}

async function exerciseClippy(page) {
  const originalViewport = page.viewportSize();
  ensure(originalViewport?.width > 768, 'Clippy necesita iniciar la auditoria en viewport desktop');

  await page.evaluate(() => {
    const manager = window.zarateXP?.clippyManager;
    if (!manager) throw new Error('ClippyManager no esta disponible');
    manager.welcomeShown = false;
    manager.showWelcome();
  });

  const clippy = page.locator('clippy-character');
  await clippy.waitFor({ state: 'attached', timeout: 3000 });
  await page.waitForFunction(() => {
    const host = document.querySelector('clippy-character');
    return Boolean(host?.classList.contains('show'))
      && Number.parseFloat(getComputedStyle(host).opacity) >= 0.99;
  }, null, { timeout: 4000 });

  const geometry = await clippy.evaluate((host) => {
    const shadow = host.shadowRoot;
    const character = shadow?.querySelector('.clippy');
    const dialog = shadow?.querySelector('clippy-dialog')?.shadowRoot?.querySelector('.container');
    const container = shadow?.querySelector('.container');
    const closeButton = shadow?.querySelector('.close-button');
    if (!character || !dialog || !container) return { complete: false };

    const characterRect = character.getBoundingClientRect();
    const dialogRect = dialog.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const closeRect = closeButton?.getBoundingClientRect() || containerRect;
    const contentBounds = {
      left: Math.min(characterRect.left, dialogRect.left, containerRect.left, closeRect.left),
      top: Math.min(characterRect.top, dialogRect.top, containerRect.top, closeRect.top),
      right: Math.max(characterRect.right, dialogRect.right, containerRect.right, closeRect.right),
      bottom: Math.max(characterRect.bottom, dialogRect.bottom, containerRect.bottom, closeRect.bottom)
    };

    return {
      complete: true,
      visible: getComputedStyle(host).display !== 'none'
        && getComputedStyle(host).visibility !== 'hidden'
        && Number.parseFloat(getComputedStyle(host).opacity) >= 0.99,
      characterRightGap: window.innerWidth - characterRect.right,
      dialogAtLeft: dialogRect.right <= characterRect.left + 1,
      contentContained: contentBounds.left >= -1
        && contentBounds.top >= -1
        && contentBounds.right <= window.innerWidth + 1
        && contentBounds.bottom <= window.innerHeight + 1,
      character: {
        left: characterRect.left,
        right: characterRect.right,
        top: characterRect.top,
        bottom: characterRect.bottom
      },
      dialog: {
        left: dialogRect.left,
        right: dialogRect.right,
        top: dialogRect.top,
        bottom: dialogRect.bottom
      },
      contentBounds
    };
  });

  ensure(geometry.complete && geometry.visible, `Clippy no quedo visible en desktop (${JSON.stringify(geometry)})`);
  ensure(geometry.characterRightGap >= 3.5 && geometry.characterRightGap <= 8.5, `Clippy no quedo a 4-8 px del margen derecho (${JSON.stringify(geometry)})`);
  ensure(geometry.dialogAtLeft, `El globo de Clippy no quedo a la izquierda del personaje (${JSON.stringify(geometry)})`);
  ensure(geometry.contentContained, `Clippy o su globo quedaron fuera del viewport (${JSON.stringify(geometry)})`);

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => !document.querySelector('clippy-character'), null, { timeout: 2500 });
    ensure(await page.locator('clippy-character').count() === 0, 'Clippy no se retiro al cambiar a viewport movil');
  } finally {
    await page.setViewportSize(originalViewport);
  }

  return 'Clippy: visible y al margen en desktop, globo a la izquierda y teardown responsive';
}

async function exerciseApiCenter(page) {
  const appWindow = await openApp(page, 'api-center');
  const root = appWindow.locator('[data-api-root]');

  await appWindow.locator('[data-weather-result] .xp-weather-card').waitFor({ timeout: 12000 });
  ensure((await appWindow.locator('[data-weather-result]').innerText()).includes('Buenos Aires'), 'API Center no renderizó el clima esperado');
  ensure(await appWindow.locator('[data-api-health="weather"]').getAttribute('data-api-status') === 'success', 'El health de clima no terminó correctamente');

  await appWindow.locator('.xp-api-sidebar [data-api-tab="github"]').click();
  await appWindow.locator('[data-github-result] .xp-github-list article').waitFor({ timeout: 12000 });
  ensure((await appWindow.locator('[data-github-result]').innerText()).includes('ZarateXP-Portfolio_v1'), 'API Center no renderizó GitHub');

  const githubTab = appWindow.locator('.xp-api-sidebar [data-api-tab="github"]');
  await githubTab.focus();
  await githubTab.press('ArrowRight');
  await appWindow.locator('[data-api-panel="countries"]:not([hidden])').waitFor();
  await appWindow.locator('[data-country-result] .xp-country-card').waitFor({ timeout: 12000 });
  ensure((await appWindow.locator('[data-country-result]').innerText()).includes('República Argentina'), 'API Center no renderizó los datos del país');

  await page.waitForFunction(() => Boolean(localStorage.getItem('zarateXP.apiCache.country.population.arg')));
  await page.waitForFunction(() => document.querySelector('[data-api-root]')?.__apiCenterApp?.requests.size === 0);
  await page.waitForTimeout(500);
  await appWindow.locator('.xp-api-sidebar [data-api-clear-cache]').click();
  const cacheState = await page.evaluate(() => ({
    keys: Object.keys(localStorage).filter((key) => key.startsWith('zarateXP.apiCache.')),
    log: document.querySelector('[data-api-log]')?.textContent || ''
  }));
  ensure(cacheState.keys.length === 0, `API Center no limpió su caché (${JSON.stringify(cacheState)})`);

  await appWindow.locator('.xp-api-sidebar [data-api-run-all]').click();
  await page.waitForFunction(() => {
    const rootNode = document.querySelector('.window[data-window-id="api-center"] [data-api-root]');
    const log = rootNode?.querySelector('[data-api-log]')?.textContent || '';
    return rootNode?.getAttribute('aria-busy') === 'false' && log.includes('Ejecución completa');
  }, null, { timeout: 12000 });
  ensure((await appWindow.locator('[data-api-last-updated]').innerText()).includes('Última respuesta'), 'API Center no informó frescura');

  return 'API Center: clima, GitHub, países, teclado, cache y ejecución paralela';
}

async function exerciseMlopsLifecycle(page) {
  const desktopIcon = page.locator('.desktop-icons > .desktop-icon[data-program-name="n8n-flows"]');
  await desktopIcon.waitFor({ state: 'visible', timeout: 12000 });
  await desktopIcon.dblclick();

  let appWindow = page.locator('#windows-container .window[data-window-id="n8n-flows"]');
  await appWindow.waitFor({ state: 'visible', timeout: 12000 });
  let root = appWindow.locator('[data-mlops-root]');
  await root.waitFor({ state: 'visible', timeout: 12000 });

  const initialAudit = await root.evaluate((rootNode) => {
    const stages = Array.from(rootNode.querySelectorAll('[data-mlops-stage][data-stage-id]'));
    const stageIds = stages.map((stage) => stage.dataset.stageId);
    const controls = ['run', 'approve', 'drift', 'reset'].map((name) => rootNode.querySelector(`[data-mlops-${name}]`));
    const progress = rootNode.querySelector('[data-mlops-progress]');
    const status = rootNode.querySelector('[data-mlops-status]');
    const log = rootNode.querySelector('[data-mlops-log]');
    const accessibleName = (element) => (element?.getAttribute('aria-label') || element?.textContent || '').trim();

    return {
      stageCount: stages.length,
      uniqueStageIds: new Set(stageIds).size,
      stageIdsComplete: stageIds.every(Boolean),
      stagesFocusable: stages.every((stage) => stage.tabIndex >= 0 && accessibleName(stage).length > 0),
      controlsPresent: controls.every(Boolean),
      controlsNamed: controls.every((control) => accessibleName(control).length > 0),
      rootNamed: Boolean(rootNode.getAttribute('aria-label') || rootNode.getAttribute('aria-labelledby')),
      progressSemantic: Boolean(progress && (progress.tagName === 'PROGRESS' || progress.getAttribute('role') === 'progressbar')),
      progressValue: Number(progress?.value ?? progress?.getAttribute('aria-valuenow')),
      progressMax: Number(progress?.max ?? progress?.getAttribute('aria-valuemax')),
      statusLive: status?.getAttribute('role') === 'status' && ['polite', 'assertive'].includes(status.getAttribute('aria-live')),
      logLive: log?.getAttribute('role') === 'log' || ['polite', 'assertive'].includes(log?.getAttribute('aria-live')),
      initialState: rootNode.dataset.state,
      stagesIdle: stages.every((stage) => stage.dataset.state === 'idle')
    };
  });

  ensure(initialAudit.stageCount === 8 && initialAudit.uniqueStageIds === 8 && initialAudit.stageIdsComplete, `El ciclo MLOps no expuso ocho etapas únicas (${JSON.stringify(initialAudit)})`);
  ensure(initialAudit.stagesFocusable && initialAudit.controlsPresent && initialAudit.controlsNamed && initialAudit.rootNamed, 'La app MLOps dejó etapas o controles sin acceso y nombre semántico');
  ensure(initialAudit.progressSemantic && initialAudit.progressValue === 0 && initialAudit.progressMax === 100, 'El progreso MLOps inicial no es un progressbar 0/100');
  ensure(initialAudit.statusLive && initialAudit.logLive, 'La app MLOps no anunció estado y eventos con regiones vivas');
  ensure(initialAudit.initialState === 'idle' && initialAudit.stagesIdle, 'La app MLOps no abrió en estado limpio');

  const stages = root.locator('[data-mlops-stage][data-stage-id]');
  await stages.first().focus();
  await stages.first().press('ArrowRight');
  ensure(await stages.nth(1).evaluate((stage) => document.activeElement === stage), 'Las etapas MLOps no permiten recorrer el ciclo con flechas');

  const run = root.locator('[data-mlops-run]');
  const approve = root.locator('[data-mlops-approve]');
  const drift = root.locator('[data-mlops-drift]');
  const reset = root.locator('[data-mlops-reset]');

  await run.dblclick();
  await page.waitForFunction(() => {
    const rootNode = document.querySelector('.window[data-window-id="n8n-flows"] [data-mlops-root]');
    return rootNode?.dataset.state === 'running';
  }, null, { timeout: 5000 });

  const executionAudit = await root.evaluate(async (rootNode) => {
    const progress = rootNode.querySelector('[data-mlops-progress]');
    const samples = [];
    const startedAt = Date.now();

    while (rootNode.dataset.state !== 'awaiting_approval' && Date.now() - startedAt < 20000) {
      const running = rootNode.querySelectorAll('[data-mlops-stage][data-state="running"]').length;
      samples.push({
        state: rootNode.dataset.state,
        running,
        progress: Number(progress?.value ?? progress?.getAttribute('aria-valuenow')),
        busy: rootNode.getAttribute('aria-busy')
      });
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }

    return {
      reachedGate: rootNode.dataset.state === 'awaiting_approval',
      maxRunning: Math.max(0, ...samples.map((sample) => sample.running)),
      hadRunningStage: samples.some((sample) => sample.running === 1),
      announcedBusy: samples.some((sample) => sample.busy === 'true'),
      progressMonotonic: samples.every((sample, index) => index === 0 || sample.progress >= samples[index - 1].progress),
      finalProgress: Number(progress?.value ?? progress?.getAttribute('aria-valuenow'))
    };
  });

  ensure(executionAudit.reachedGate, 'La ejecución MLOps no llegó al gate de aprobación');
  ensure(executionAudit.maxRunning === 1 && executionAudit.hadRunningStage, `El doble clic inició ejecuciones solapadas (${JSON.stringify(executionAudit)})`);
  ensure(executionAudit.announcedBusy && executionAudit.progressMonotonic, 'La ejecución MLOps no comunicó actividad o hizo retroceder el progreso');
  ensure(executionAudit.finalProgress > 0 && executionAudit.finalProgress < 100, 'El gate de aprobación no detuvo el ciclo antes del despliegue');
  ensure(await approve.isEnabled(), 'El gate no habilitó la aprobación humana');
  ensure(await root.locator('[data-mlops-stage][data-state="waiting"]').count() === 1, 'El gate no dejó exactamente una etapa esperando aprobación');
  const gateIsVisible = await root.locator('[data-mlops-stage][data-state="waiting"]').evaluate((stage) => {
    const scroller = stage.closest('.xp-mlops-flow-scroll');
    const stageRect = stage.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    return stageRect.left >= scrollerRect.left - 1 && stageRect.right <= scrollerRect.right + 1;
  });
  ensure(gateIsVisible, 'El pipeline no llevó el gate activo al viewport horizontal');

  await approve.click();
  await page.waitForFunction(() => {
    const rootNode = document.querySelector('.window[data-window-id="n8n-flows"] [data-mlops-root]');
    const progress = rootNode?.querySelector('[data-mlops-progress]');
    return rootNode?.dataset.state === 'completed' && Number(progress?.value ?? progress?.getAttribute('aria-valuenow')) === 100;
  }, null, { timeout: 20000 });

  const completedAudit = await root.evaluate((rootNode) => ({
    done: rootNode.querySelectorAll('[data-mlops-stage][data-state="done"]').length,
    status: rootNode.querySelector('[data-mlops-status]')?.textContent || '',
    log: rootNode.querySelector('[data-mlops-log]')?.textContent || '',
    busy: rootNode.getAttribute('aria-busy')
  }));
  ensure(completedAudit.done === 8, `El ciclo terminó con ${completedAudit.done}/8 etapas completas`);
  ensure(/ciclo completado/i.test(`${completedAudit.status} ${completedAudit.log}`) && completedAudit.busy === 'false', 'La app MLOps no anunció claramente la finalización');

  await drift.click();
  await page.waitForFunction(() => {
    const rootNode = document.querySelector('.window[data-window-id="n8n-flows"] [data-mlops-root]');
    return rootNode?.dataset.state === 'drift_detected';
  }, null, { timeout: 5000 });
  const driftFeedback = await root.locator('[data-mlops-status], [data-mlops-log]').allInnerTexts();
  ensure(/(?:drift|deriva|rollback|reentren)/i.test(driftFeedback.join(' ')), 'La simulación de drift no explicó detección, rollback o reentrenamiento');
  ensure(await root.locator('[data-mlops-stage][data-state="warning"]').count() >= 1, 'La simulación de drift no marcó visual y semánticamente la alerta');
  await page.waitForTimeout(250);
  const driftIsVisible = await root.locator('[data-mlops-stage][data-state="warning"]').evaluate((stage) => {
    const scroller = stage.closest('.xp-mlops-flow-scroll');
    const stageRect = stage.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    return stageRect.left >= scrollerRect.left - 1 && stageRect.right <= scrollerRect.right + 1;
  });
  ensure(driftIsVisible, 'El pipeline no llevó la alerta de drift al viewport horizontal');

  await reset.click();
  await page.waitForFunction(() => {
    const rootNode = document.querySelector('.window[data-window-id="n8n-flows"] [data-mlops-root]');
    const progress = rootNode?.querySelector('[data-mlops-progress]');
    return rootNode?.dataset.state === 'idle' && Number(progress?.value ?? progress?.getAttribute('aria-valuenow')) === 0;
  });
  ensure(await root.locator('[data-mlops-stage][data-state="idle"]').count() === 8, 'Reiniciar no devolvió las ocho etapas a idle');

  await run.dblclick();
  await page.waitForFunction(() => {
    const rootNode = document.querySelector('.window[data-window-id="n8n-flows"] [data-mlops-root]');
    const progress = rootNode?.querySelector('[data-mlops-progress]');
    return rootNode?.dataset.state === 'running' && Number(progress?.value ?? progress?.getAttribute('aria-valuenow')) > 0;
  }, null, { timeout: 7000 });
  await reset.click();
  await page.waitForTimeout(900);
  const cancelledAudit = await root.evaluate((rootNode) => ({
    state: rootNode.dataset.state,
    progress: Number(rootNode.querySelector('[data-mlops-progress]')?.value ?? 0),
    idle: rootNode.querySelectorAll('[data-mlops-stage][data-state="idle"]').length,
    running: rootNode.querySelectorAll('[data-mlops-stage][data-state="running"]').length
  }));
  ensure(cancelledAudit.state === 'idle' && cancelledAudit.progress === 0 && cancelledAudit.idle === 8 && cancelledAudit.running === 0, `Reiniciar no canceló los callbacks pendientes (${JSON.stringify(cancelledAudit)})`);

  const originalViewport = page.viewportSize();
  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('n8n-flows'));
  await appWindow.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 390, height: 844 });
  appWindow = await openApp(page, 'n8n-flows');
  root = appWindow.locator('[data-mlops-root]');
  await root.waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForTimeout(200);
  const mobileAudit = await root.evaluate((rootNode) => {
    const rootRect = rootNode.getBoundingClientRect();
    const controls = ['run', 'approve', 'drift', 'reset'].map((name) => rootNode.querySelector(`[data-mlops-${name}]`));
    const toolbarRect = rootNode.querySelector('.xp-mlops-toolbar').getBoundingClientRect();
    const canvasRect = rootNode.querySelector('.xp-mlops-canvas').getBoundingClientRect();
    const feedbackRect = rootNode.querySelector('[data-mlops-feedback]').getBoundingClientRect();
    const inspectorRect = rootNode.querySelector('[data-mlops-inspector]').getBoundingClientRect();
    const logRect = rootNode.querySelector('.xp-mlops-log-panel').getBoundingClientRect();
    const stageRects = Array.from(rootNode.querySelectorAll('[data-mlops-stage]'), (stage) => stage.getBoundingClientRect());
    return {
      noHorizontalOverflow: rootNode.scrollWidth <= rootNode.clientWidth + 1,
      controlsVisible: controls.every((control) => {
        const rect = control.getBoundingClientRect();
        return rect.width >= 40 && rect.height >= 40
          && rect.left >= rootRect.left - 1 && rect.right <= rootRect.right + 1;
      }),
      toolbarContainsControls: controls.every((control) => control.getBoundingClientRect().bottom <= toolbarRect.bottom + 1),
      orderedStages: stageRects.every((rect, index) => index === 0 || rect.top >= stageRects[index - 1].bottom - 1),
      canvasContainsFlow: feedbackRect.bottom <= canvasRect.bottom + 1,
      sectionsDoNotOverlap: canvasRect.bottom <= inspectorRect.top + 1 && inspectorRect.bottom <= logRect.top + 1,
      rootContained: rootRect.left >= -1 && rootRect.right <= window.innerWidth + 1
    };
  });
  ensure(Object.values(mobileAudit).every(Boolean), `La app MLOps desborda, superpone secciones o pierde controles en móvil (${JSON.stringify(mobileAudit)})`);
  await page.setViewportSize(originalViewport);

  return 'MLOps n8n: icono, 8 etapas, gate humano, drift, reset, concurrencia, accesibilidad y móvil';
}

async function exerciseSolitaire(page) {
  const appWindow = await openApp(page, 'solitaire');
  await appWindow.locator('[data-tableau-column]').nth(6).waitFor({ timeout: 12000 });

  const columns = await appWindow.locator('[data-tableau-column]').count();
  const foundations = await appWindow.locator('[data-foundation]').count();
  const cards = await appWindow.locator('[data-tableau-column] [data-card-id]').count();
  ensure(columns === 7 && foundations === 4 && cards === 28, `Reparto de Solitario inválido (${columns} columnas, ${foundations} fundaciones, ${cards} cartas)`);

  await appWindow.locator('[data-pile="stock"]').click();
  await appWindow.locator('[data-pile="waste"] [data-card-id]').waitFor();
  await page.waitForFunction(() => {
    const value = document.querySelector('.window[data-window-id="solitaire"] [data-solitaire-time]')?.textContent;
    return value && value !== '00:00';
  }, null, { timeout: 3500 });
  ensure(!/^0\s/.test((await appWindow.locator('[data-solitaire-moves]').innerText()).trim()), 'Solitario no registró el movimiento');

  await appWindow.locator('[data-solitaire-hint]').click();
  ensure((await appWindow.locator('[data-solitaire-status]').innerText()).trim().length > 0, 'Solitario no anunció la pista');
  await appWindow.locator('[data-solitaire-undo]').click();
  ensure((await appWindow.locator('[data-solitaire-score]').innerText()).includes('pts'), 'Solitario no actualizó el puntaje');

  return 'Solitario: reparto de 52 cartas, reloj, movimientos, pista y deshacer';
}

async function exerciseWinamp(page) {
  let appWindow = await openApp(page, 'winamp');
  const root = appWindow.locator('[data-winamp-root]');
  await page.waitForFunction(() => {
    const windowNode = document.querySelector('.window[data-window-id="winamp"]');
    return windowNode?._winampProApp?.tracks?.length === 6;
  });
  await page.waitForFunction(() => {
    const windowNode = document.querySelector('.window[data-window-id="winamp"]');
    if (!windowNode) return false;
    const transform = getComputedStyle(windowNode).transform;
    if (transform === 'none') return true;
    const matrix = new DOMMatrixReadOnly(transform);
    return Math.abs(matrix.a - 1) < 0.001 && Math.abs(matrix.d - 1) < 0.001;
  });

  const playlist = appWindow.locator('[data-winamp-playlist] [data-track-index]');
  ensure(await playlist.count() === 6, 'Winamp no renderizó las seis pistas esperadas');
  const trackOrder = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return app.tracks.slice(0, 2).map(({ title, artist, src, kind }) => ({ title, artist, src, kind }));
  });
  ensure(trackOrder[0].artist === 'AC/DC' && trackOrder[0].title === 'Thunderstruck', 'Thunderstruck no quedó primero en Winamp');
  ensure(trackOrder[1].artist === 'Soda Stereo' && /Trátame suavemente/.test(trackOrder[1].title), 'Trátame suavemente no quedó segunda en Winamp');
  ensure(trackOrder.every((track) => track.kind === 'media' && track.src.endsWith('.mp3')), 'Las dos primeras pistas no apuntan a MP3 reales');
  ensure(await playlist.first().getAttribute('aria-current') === 'true', 'Winamp no marcó la primera pista como activa');

  const desktopGeometry = await appWindow.evaluate((windowNode) => {
    const player = windowNode.querySelector('[data-winamp-root]');
    const controls = Array.from(windowNode.querySelectorAll('.xp-winamp-transport button'));
    const rootRect = player.getBoundingClientRect();
    return {
      noHorizontalOverflow: player.scrollWidth <= player.clientWidth + 1,
      controlsVisible: controls.every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 36 && rect.height >= 30 && rect.left >= rootRect.left && rect.right <= rootRect.right + 1;
      })
    };
  });
  ensure(desktopGeometry.noHorizontalOverflow, 'Winamp todavía desborda horizontalmente en desktop');
  ensure(desktopGeometry.controlsVisible, 'Winamp tiene controles recortados o demasiado pequeños en desktop');

  await appWindow.locator('[data-winamp-action="play"]').click();
  await page.waitForFunction(() => {
    const app = document.querySelector('.window[data-window-id="winamp"]')?._winampProApp;
    return app?.isPlaying && !app.audio.paused && app.audio.currentTime > 0.15;
  }, null, { timeout: 12000 });
  await page.waitForFunction(() => {
    const app = document.querySelector('.window[data-window-id="winamp"]')?._winampProApp;
    return app?.audioContext?.state === 'running'
      && Boolean(app.analyser)
      && (app.frequencyData?.length || 0) > 0
      && (app.raf !== null || app.displayTimer !== null);
  }, null, { timeout: 6000 });
  const playingState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return {
      state: app.root.dataset.winampState,
      duration: app.audio.duration,
      analyserReady: app.audioContext?.state === 'running' && Boolean(app.analyser) && (app.frequencyData?.length || 0) > 0,
      visualizerScheduled: app.raf !== null || app.displayTimer !== null
    };
  });
  ensure(playingState.state === 'play' && playingState.duration > 290, 'Winamp no reprodujo Thunderstruck correctamente');
  ensure(playingState.analyserReady && playingState.visualizerScheduled, 'El grafo de audio o el visualizador de Winamp no quedó activo');

  await appWindow.locator('[data-winamp-action="pause"]').click();
  const pausedState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return { playing: app.isPlaying, paused: app.audio.paused, position: app.position, raf: app.raf, scheduler: app.scheduler };
  });
  ensure(!pausedState.playing && pausedState.paused && pausedState.position > 0 && pausedState.raf === null && pausedState.scheduler === null, 'Winamp no pausó y limpió su animación');

  await appWindow.locator('[data-winamp-seek]').fill('500');
  const seekState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return { position: app.position, duration: app.currentDuration(), audioTime: app.audio.currentTime };
  });
  ensure(Math.abs(seekState.position - seekState.duration / 2) < 1.5 && Math.abs(seekState.audioTime - seekState.position) < 1.5, 'Winamp no aplicó el seek al 50%');

  await appWindow.locator('[data-winamp-volume]').fill('25');
  await page.waitForFunction(() => {
    const app = document.querySelector('.window[data-window-id="winamp"]')?._winampProApp;
    return app?.gain && Math.abs(app.gain.gain.value - 0.25) < 0.04;
  });
  const mixerState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return { gain: app.gain.gain.value, label: app.volumeOutput.textContent };
  });
  ensure(Math.abs(mixerState.gain - 0.25) < 0.04 && mixerState.label === '25%', 'Winamp no aplicó el volumen visible al grafo de audio');

  const eqInputs = appWindow.locator('[data-eq-band]');
  await eqInputs.nth(0).fill('-8');
  await eqInputs.nth(1).fill('4');
  await eqInputs.nth(2).fill('10');
  const eqState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    const panel = windowNode.querySelector('.xp-winamp-eq');
    const panelRect = panel.getBoundingClientRect();
    const controls = Array.from(panel.querySelectorAll('.xp-eq-control'));
    return {
      values: app.eqInputs.map((input) => Number(input.value)),
      outputs: Array.from(panel.querySelectorAll('[data-eq-output]')).map((output) => output.textContent),
      gains: [app.bass.gain.value, app.mid.gain.value, app.treble.gain.value],
      types: [app.bass.type, app.mid.type, app.treble.type],
      frequencies: [app.bass.frequency.value, app.mid.frequency.value, app.treble.frequency.value],
      customAppearance: app.eqInputs.every((input) => getComputedStyle(input).appearance === 'none'),
      verticalOrientation: app.eqInputs.every((input) => input.getAttribute('aria-orientation') === 'vertical'),
      noHorizontalOverflow: panel.scrollWidth <= panel.clientWidth + 1,
      controlsContained: controls.every((control) => {
        const rect = control.getBoundingClientRect();
        return rect.left >= panelRect.left && rect.right <= panelRect.right + 1 && rect.top >= panelRect.top && rect.bottom <= panelRect.bottom + 1;
      })
    };
  });
  ensure(eqState.values.join(',') === '-8,4,10' && eqState.outputs.join(',') === '-8 dB,+4 dB,+10 dB', 'Winamp no sincronizó los valores visibles del ecualizador');
  ensure(eqState.gains.join(',') === '-8,4,10', 'Winamp no aplicó las ganancias del ecualizador al grafo Web Audio');
  ensure(eqState.types.join(',') === 'lowshelf,peaking,highshelf' && eqState.frequencies.join(',') === '60,1000,14000', 'Winamp no respetó las bandas declaradas del ecualizador');
  ensure(eqState.customAppearance && eqState.verticalOrientation && eqState.noHorizontalOverflow && eqState.controlsContained, 'Winamp volvió a mostrar controles nativos, inaccesibles o desalineados en el ecualizador');

  const seekBeforeEqKeyboard = await appWindow.locator('[data-winamp-seek]').inputValue();
  await eqInputs.nth(0).focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  const eqKeyboardState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return {
      value: Number(app.eqInputs[0].value),
      output: app.eqOutputs.get('bass')?.textContent,
      gain: app.bass.gain.value,
      seek: app.seekEl.value
    };
  });
  ensure(eqKeyboardState.value === -11 && eqKeyboardState.output === '-11 dB' && eqKeyboardState.gain === -11 && eqKeyboardState.seek === seekBeforeEqKeyboard, 'Winamp no manejó correctamente el teclado dentro del ecualizador');

  const eqReset = appWindow.locator('[data-winamp-action="eq-reset"]');
  await eqReset.click();
  const resetEqState = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return {
      values: app.eqInputs.map((input) => Number(input.value)),
      outputs: Array.from(app.eqOutputs.values()).map((output) => output.textContent),
      gains: [app.bass.gain.value, app.mid.gain.value, app.treble.gain.value],
      status: app.statusEl.textContent
    };
  });
  ensure(resetEqState.values.every((value) => value === 0) && resetEqState.outputs.every((value) => value === '0 dB') && resetEqState.gains.every((value) => value === 0) && resetEqState.status.includes('0 dB'), 'Winamp no restableció completamente el ecualizador');

  await eqInputs.nth(0).fill('-6');
  await eqInputs.nth(1).fill('3');
  await eqInputs.nth(2).fill('7');

  await playlist.nth(1).click();
  await page.waitForFunction(() => {
    const app = document.querySelector('.window[data-window-id="winamp"]')?._winampProApp;
    return app?.trackIndex === 1 && app?.isPlaying && !app.audio.paused && app.audio.currentTime > 0.1;
  }, null, { timeout: 12000 });
  ensure((await appWindow.locator('[data-winamp-title]').innerText()).includes('Trátame suavemente'), 'Winamp no actualizó el readout de Soda Stereo');

  const shuffle = appWindow.locator('[data-winamp-action="shuffle"]');
  const repeat = appWindow.locator('[data-winamp-action="repeat"]');
  await shuffle.click();
  await repeat.click();
  ensure(await shuffle.getAttribute('aria-pressed') === 'true' && await repeat.getAttribute('aria-pressed') === 'true', 'Winamp no expuso los estados de shuffle y repeat');

  await appWindow.locator('[data-winamp-action="stop"]').click();
  const stopped = await appWindow.evaluate((windowNode) => {
    const app = windowNode._winampProApp;
    return { playing: app.isPlaying, position: app.position, audioTime: app.audio.currentTime, state: app.root.dataset.winampState };
  });
  ensure(!stopped.playing && stopped.position === 0 && stopped.audioTime === 0 && stopped.state === 'stop', 'Winamp no volvió a cero al detener');

  const reducedMotionState = await appWindow.evaluate(async (windowNode) => {
    const app = windowNode._winampProApp;
    document.body.classList.add('xp-no-animations');
    await app.play();
    await new Promise((resolve) => setTimeout(resolve, 550));
    const state = {
      playing: app.isPlaying,
      raf: app.raf,
      displayTimer: app.displayTimer,
      playbackState: app.root.dataset.winampState
    };
    app.stop();
    document.body.classList.remove('xp-no-animations');
    return state;
  });
  ensure(reducedMotionState.playing && reducedMotionState.raf === null && reducedMotionState.displayTimer !== null && reducedMotionState.playbackState === 'play', 'Winamp no respetó el modo de movimiento reducido');

  const stoppedDuringLoad = await appWindow.evaluate(async (windowNode) => {
    const app = windowNode._winampProApp;
    const originalPlay = app.audio.play;
    app.audio.play = () => new Promise((resolve, reject) => {
      window.setTimeout(() => reject(new DOMException('Reproducción interrumpida', 'AbortError')), 120);
    });
    const pending = app.play();
    await new Promise((resolve) => setTimeout(resolve, 20));
    app.stop();
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 130));
    const state = {
      playing: app.isPlaying,
      loading: app.isLoading,
      playbackState: app.root.dataset.winampState,
      hasError: Boolean(app.root.dataset.winampError),
      pauseActive: app.root.querySelector('[data-winamp-action="pause"]').classList.contains('active')
    };
    app.audio.play = originalPlay;
    return state;
  });
  ensure(!stoppedDuringLoad.playing && !stoppedDuringLoad.loading && stoppedDuringLoad.playbackState === 'stop' && !stoppedDuringLoad.hasError && !stoppedDuringLoad.pauseActive, 'Winamp dejó que una carga cancelada sobrescribiera el estado STOP');

  const failedPlayback = await appWindow.evaluate(async (windowNode) => {
    const app = windowNode._winampProApp;
    const originalPlay = app.audio.play;
    app.audio.play = () => Promise.reject(new Error('fallo simulado'));
    await app.play();
    const state = {
      playing: app.isPlaying,
      loading: app.isLoading,
      playbackState: app.root.dataset.winampState,
      pauseActive: app.root.querySelector('[data-winamp-action="pause"]').classList.contains('active'),
      raf: app.raf,
      scheduler: app.scheduler,
      activeNodes: app.activeNodes.size
    };
    app.audio.play = originalPlay;
    app.stop();
    return state;
  });
  ensure(!failedPlayback.playing && !failedPlayback.loading && failedPlayback.playbackState === 'error' && !failedPlayback.pauseActive && failedPlayback.raf === null && failedPlayback.scheduler === null && failedPlayback.activeNodes === 0, 'Winamp no limpió correctamente un error de reproducción');

  await appWindow.evaluate((windowNode) => { window.__winampSmokeClosed = windowNode._winampProApp; });
  await page.evaluate(() => window.zarateXP.windowManager.closeWindow('winamp'));
  await appWindow.waitFor({ state: 'detached' });
  await page.waitForFunction(() => {
    const app = window.__winampSmokeClosed;
    return app?.destroyed && app.scheduler === null && app.raf === null && app.displayTimer === null
      && app.motionObserver === null && app.activeNodes.size === 0
      && (!app.audioContext || app.audioContext.state === 'closed');
  });

  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  appWindow = await openApp(page, 'winamp');
  await page.waitForTimeout(300);
  const restoredEqState = await appWindow.evaluate(async (windowNode) => {
    const app = windowNode._winampProApp;
    await app.ensureAudioGraph();
    const panel = windowNode.querySelector('.xp-winamp-eq');
    const panelRect = panel.getBoundingClientRect();
    const controls = Array.from(panel.querySelectorAll('.xp-eq-control'));
    return {
      values: app.eqInputs.map((input) => Number(input.value)),
      outputs: Array.from(app.eqOutputs.values()).map((output) => output.textContent),
      gains: [app.bass.gain.value, app.mid.gain.value, app.treble.gain.value],
      noHorizontalOverflow: panel.scrollWidth <= panel.clientWidth + 1,
      controlsReachable: controls.every((control) => {
        const rect = control.getBoundingClientRect();
        return rect.width >= 43.5 && rect.height >= 87.5
          && rect.left >= panelRect.left && rect.right <= panelRect.right + 1
          && rect.top >= panelRect.top && rect.bottom <= panelRect.bottom + 1;
      }),
      customAppearance: app.eqInputs.every((input) => getComputedStyle(input).appearance === 'none')
    };
  });
  ensure(restoredEqState.values.join(',') === '-6,3,7' && restoredEqState.outputs.join(',') === '-6 dB,+3 dB,+7 dB' && restoredEqState.gains.join(',') === '-6,3,7', 'Winamp no restauró las preferencias del ecualizador');
  ensure(restoredEqState.noHorizontalOverflow && restoredEqState.controlsReachable && restoredEqState.customAppearance, 'Winamp desalineó el ecualizador personalizado en móvil');
  const mobileGeometry = await appWindow.evaluate((windowNode) => {
    const player = windowNode.querySelector('[data-winamp-root]');
    const workspace = windowNode.querySelector('.xp-winamp-workspace');
    const transport = windowNode.querySelector('.xp-winamp-transport');
    const windowRect = windowNode.getBoundingClientRect();
    const controls = Array.from(windowNode.querySelectorAll('.xp-winamp-transport button'));
    return {
      noHorizontalOverflow: player.scrollWidth <= player.clientWidth + 1,
      windowContained: windowRect.left >= -1 && windowRect.right <= window.innerWidth + 1,
      oneColumn: getComputedStyle(workspace).display === 'contents'
        || getComputedStyle(workspace).gridTemplateColumns.trim().split(/\s+/).length === 1,
      transport: { scrollWidth: transport.scrollWidth, clientWidth: transport.clientWidth },
      buttons: controls.map((button) => {
        const rect = button.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }),
      controlsReachable: transport.scrollWidth <= transport.clientWidth + 1 && controls.every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 43.5 && rect.height >= 43.5;
      })
    };
  });
  ensure(mobileGeometry.noHorizontalOverflow && mobileGeometry.windowContained && mobileGeometry.oneColumn && mobileGeometry.controlsReachable, `Winamp no se adaptó al viewport móvil (${JSON.stringify(mobileGeometry)})`);
  await page.setViewportSize(originalViewport);

  return 'Winamp: MP3 reales, controles, EQ personalizado persistente, errores, cleanup y layout móvil';
}

async function exerciseMinesweeper(page) {
  const appWindow = await openApp(page, 'minesweeper');
  const board = appWindow.locator('[data-ms-board]');
  await board.waitFor({ state: 'visible', timeout: 12000 });

  const firstCell = board.locator('.xp-cell').first();
  await firstCell.focus();
  await firstCell.press('f');
  ensure(await firstCell.evaluate((cell) => cell.classList.contains('flagged')), 'Buscaminas no colocó la bandera con teclado');
  await firstCell.press('f');
  ensure(await firstCell.evaluate((cell) => cell.classList.contains('question')), 'Buscaminas no mostró el estado dudoso');
  await firstCell.press('f');
  ensure(await firstCell.evaluate((cell) => !cell.classList.contains('flagged') && !cell.classList.contains('question')), 'Buscaminas no completó el ciclo de marcas');

  const difficulties = [
    { key: 'beginner', cells: 81, mines: 10 },
    { key: 'intermediate', cells: 256, mines: 40 },
    { key: 'expert', cells: 480, mines: 99 }
  ];

  for (const difficulty of difficulties) {
    await appWindow.locator(`[data-ms-difficulty="${difficulty.key}"]`).click();
    await page.waitForFunction(({ key, count }) => {
      const root = document.querySelector('.window[data-window-id="minesweeper"] [data-minesweeper-root]');
      return root?._minesweeperXP?.difficultyKey === key
        && root.querySelectorAll('[data-ms-board] .xp-cell').length === count;
    }, { key: difficulty.key, count: difficulty.cells });

    const safeCell = board.locator('.xp-cell').first();
    await safeCell.click();

    const generated = await appWindow.locator('[data-minesweeper-root]').evaluate((root) => {
      const game = root._minesweeperXP;
      const clicked = game.board[0][0];
      const mine = game.board.flat().find((cell) => cell.mine);
      const mineCount = game.board.flat().filter((cell) => cell.mine).length;
      const safeArea = clicked
        ? [clicked, ...game.neighbors(clicked.row, clicked.col)].every((cell) => !cell.mine)
        : false;
      return {
        minesPlaced: game.minesPlaced,
        mineCount,
        safeArea,
        mine: mine ? { row: mine.row, col: mine.col } : null
      };
    });

    ensure(generated.minesPlaced, `Buscaminas no distribuyó minas en ${difficulty.key}`);
    ensure(generated.mineCount === difficulty.mines, `Buscaminas generó ${generated.mineCount}/${difficulty.mines} minas en ${difficulty.key}`);
    ensure(generated.safeArea, `Buscaminas no protegió el primer clic y su vecindad en ${difficulty.key}`);
    ensure(generated.mine, `Buscaminas no generó una mina jugable en ${difficulty.key}`);

    await appWindow.locator('[data-minesweeper-root]').evaluate((root, mine) => {
      root._minesweeperXP.primaryAction(mine.row, mine.col);
    }, generated.mine);

    const visibleMines = appWindow.locator('[data-ms-board] [data-mine].mine-visible');
    await visibleMines.first().waitFor({ state: 'visible' });
    const visibleMineCount = await visibleMines.count();
    ensure(visibleMineCount === difficulty.mines, `Buscaminas mostró ${visibleMineCount}/${difficulty.mines} minas al perder en ${difficulty.key}`);
    ensure((await visibleMines.first().innerText()).includes('✹'), `Buscaminas no renderizó el glifo visible de mina en ${difficulty.key}`);
    ensure(/todas las minas estan visibles/i.test(await appWindow.locator('[data-ms-status]').innerText()), `Buscaminas no anunció las minas visibles en ${difficulty.key}`);
  }

  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileLayout = await appWindow.evaluate((windowNode) => {
    const body = windowNode.querySelector('.window-body').getBoundingClientRect();
    const status = windowNode.querySelector('[data-ms-status]').getBoundingClientRect();
    const boardWrap = windowNode.querySelector('.xp-board-wrap');
    return {
      statusContained: status.bottom <= body.bottom + 1,
      expertScrollsHorizontally: boardWrap.scrollWidth > boardWrap.clientWidth
    };
  });
  ensure(mobileLayout.statusContained, 'Buscaminas recortó la barra de estado en viewport móvil');
  ensure(mobileLayout.expertScrollsHorizontally, 'Buscaminas Experto no habilitó el desplazamiento horizontal en móvil');
  await page.setViewportSize(originalViewport);

  return 'Buscaminas: 10/40/99 minas, primer clic seguro, marcas, teclado, revelado total y layout móvil';
}

async function exercisePinball(page) {
  const appWindow = await openApp(page, 'pinball');
  const canvas = appWindow.locator('[data-pinball-canvas]');
  await canvas.waitFor({ state: 'visible', timeout: 12000 });
  await waitForWindowAnimation(page, 'pinball');

  const touchPad = appWindow.locator('.xp-pinball-pad');
  ensure(await touchPad.isHidden(), 'Pinball mostro el dock tactil en viewport desktop');

  const verifyDesktopCanvas = async (label) => {
    const layout = await canvas.evaluate(async (node) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = node.getBoundingClientRect();
      const stage = node.closest('.xp-pinball-canvas-stage').getBoundingClientRect();
      const style = getComputedStyle(node);
      const contentWidth = rect.width - Number.parseFloat(style.borderLeftWidth) - Number.parseFloat(style.borderRightWidth);
      const contentHeight = rect.height - Number.parseFloat(style.borderTopWidth) - Number.parseFloat(style.borderBottomWidth);
      return {
        contained: rect.width > 0 && rect.height > 0
          && rect.left >= stage.left - 1 && rect.right <= stage.right + 1
          && rect.top >= stage.top - 1 && rect.bottom <= stage.bottom + 1,
        ratioError: Math.abs((contentWidth / contentHeight) / (520 / 700) - 1),
        canvas: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        stage: { left: stage.left, top: stage.top, right: stage.right, bottom: stage.bottom }
      };
    });
    ensure(layout.contained, `Pinball recortó el tablero o resorte en escritorio ${label} (${JSON.stringify(layout)})`);
    ensure(Number.isFinite(layout.ratioError) && layout.ratioError <= PINBALL_RATIO_TOLERANCE, `Pinball deformó el tablero en escritorio ${label} (${JSON.stringify(layout)})`);
  };
  const originalViewport = page.viewportSize();
  await verifyDesktopCanvas(`${originalViewport.width}x${originalViewport.height} inicial`);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await verifyDesktopCanvas('1280x720');
  } finally {
    await page.setViewportSize(originalViewport);
  }
  await verifyDesktopCanvas(`${originalViewport.width}x${originalViewport.height} restaurado`);

  await appWindow.locator('[data-pinball-start]').click();
  await page.waitForFunction(() => {
    const root = document.querySelector('.window[data-window-id="pinball"] [data-pinball-root]');
    const app = root?._pinballApp || root?.closest('.window')?._pinballApp;
    return app?.state === 'playing' && app?.ball?.inLauncherLane === false;
  }, null, { timeout: 8000 });
  await appWindow.locator('[data-pinball-pause]').click();
  ensure(/pausa/i.test(await appWindow.locator('[data-pinball-state]').innerText()), 'Pinball no entró en pausa');

  const sound = appWindow.locator('[data-pinball-sound]');
  const soundBefore = await sound.getAttribute('aria-pressed');
  await sound.click();
  ensure(await sound.getAttribute('aria-pressed') !== soundBefore, 'Pinball no alternó el sonido');
  ensure((await appWindow.locator('[data-pinball-mission]').innerText()).trim().length > 0, 'Pinball no informó la misión');
  ensure(Number(await appWindow.locator('[data-pinball-level]').innerText()) >= 1, 'Pinball no informó el nivel');

  await canvas.focus();
  await canvas.press('r');
  ensure((await appWindow.locator('[data-pinball-state]').innerText()).trim().length > 0, 'Pinball perdió el estado después del teclado');

  const passiveDrain = await appWindow.locator('[data-pinball-root]').evaluate((root) => {
    const app = root._pinballApp || root.closest('.window')?._pinballApp;
    app.stopLoop();
    app.resetGame({ announce: false });
    app.launchBall(0.82, { enableBallSave: false });
    app.stopLoop();

    let elapsed = 0;
    let launcherCleared = false;
    while (app.state === 'playing' && elapsed < 60) {
      app.update(1 / 60);
      elapsed += 1 / 60;
      if (!app.ball.inLauncherLane) launcherCleared = true;
    }

    const result = {
      balls: app.balls,
      elapsed,
      launcherCleared,
      state: app.state
    };
    app.resetGame({ announce: false });
    app.startLoop();
    return result;
  });
  ensure(passiveDrain.launcherCleared, 'Pinball dejó la bola bloqueada en el carril de lanzamiento');
  ensure(passiveDrain.balls === 2 && passiveDrain.state === 'ready' && passiveDrain.elapsed < 60, `Pinball no drenó una bola sin interacción (${JSON.stringify(passiveDrain)})`);

  await canvas.focus();
  for (const [key, side] of [['z', 'left'], ['/', 'right']]) {
    await page.keyboard.down(key);
    const held = await canvas.evaluate((node, sideName) => {
      const app = node.closest('[data-pinball-root]')._pinballApp;
      return sideName === 'left' ? app.isLeftPressed() : app.isRightPressed();
    }, side);
    await page.keyboard.up(key);
    ensure(held, `Pinball no respondió a la tecla clásica ${key}`);
  }

  const physics = await appWindow.locator('[data-pinball-root]').evaluate((root) => {
    const app = root._pinballApp;
    app.stopLoop();
    const reset = () => {
      app.clearControls(true);
      app.resetGame({ announce: false });
      app.leftFlipper = app.rightFlipper = 0;
      app.leftFlipperSpeed = app.rightFlipperSpeed = 0;
    };
    try {
      const weakShots = [0.25, 0.3].map((power) => {
        reset();
        app.launchBall(power, { enableBallSave: false });
        for (let frame = 0; frame < 300 && app.state === 'playing'; frame++) app.update(1 / 60);
        return { power, state: app.state, balls: app.balls, inLane: app.ball.inLauncherLane, score: app.score };
      });
      reset();
      app.beginCharge();
      for (let frame = 0; frame < 180; frame++) app.update(1 / 60);
      const heldCharge = app.charge;
      app.releaseCharge();
      let entered = false;
      for (let frame = 0; frame < 180 && !entered; frame++) {
        app.update(1 / 60);
        entered = !app.ball.inLauncherLane;
      }
      const fullLaunch = { entered, balls: app.balls };
      const flips = [30, 60, 120].map((fps) => {
        reset();
        app.state = 'playing';
        app.ball = { x: 224, y: 611, vx: 0, vy: 130, r: 9.5, safeTime: 0, inLauncherLane: false };
        app.keys.add('z');
        for (let frame = 0; frame < fps / 5; frame++) app.update(1 / fps);
        return { fps, x: app.ball.x, y: app.ball.y, vx: app.ball.vx, vy: app.ball.vy };
      });
      // Sin jugar, ninguna potencia de lanzamiento deja la bola rebotando para siempre.
      const unattended = [0.4, 0.55, 0.7, 0.85, 1].map((power) => {
        reset();
        app.launchBall(power, { enableBallSave: false });
        let elapsed = 0;
        while (app.state === 'playing' && elapsed < 25) {
          app.update(1 / 60);
          elapsed += 1 / 60;
        }
        return { power, elapsed, state: app.state };
      });
      // Con la paleta levantada, una bola que baja por el inlane queda atrapada (cradle).
      reset();
      app.state = 'playing';
      app.keys.add('z');
      for (let frame = 0; frame < 10; frame++) app.update(1 / 60);
      app.state = 'playing';
      app.ball = { x: 121.6, y: 571.7, vx: 96, vy: 72, r: 9.5, safeTime: 0, inLauncherLane: false };
      for (let frame = 0; frame < 180; frame++) app.update(1 / 60);
      const cradle = { state: app.state, x: app.ball.x, speed: Math.hypot(app.ball.vx, app.ball.vy) };
      // El ángulo de salida depende del punto de contacto: base y punta no tiran igual.
      const aim = [0.15, 0.8].map((target) => {
        reset();
        app.state = 'playing';
        app.ball = { x: 121.6, y: 571.7, vx: 96, vy: 72, r: 9.5, safeTime: 0, inLauncherLane: false };
        let flipped = false;
        for (let step = 0; step < 1200; step++) {
          const flipper = app.flipperSegment('left');
          const abx = flipper.b.x - flipper.a.x;
          const aby = flipper.b.y - flipper.a.y;
          const t = ((app.ball.x - flipper.a.x) * abx + (app.ball.y - flipper.a.y) * aby) / (abx * abx + aby * aby);
          if (!flipped && t >= target && app.ball.y > 590) {
            app.keys.add('z');
            flipped = true;
          }
          app.update(1 / 240);
          if (flipped && app.ball.vy < -200 && app.ball.y < 560) break;
        }
        return { target, speed: Math.hypot(app.ball.vx, app.ball.vy), angle: Math.atan2(-app.ball.vy, app.ball.vx) * 180 / Math.PI };
      });
      return { weakShots, heldCharge, fullLaunch, flips, unattended, cradle, aim };
    } finally {
      reset();
      app.startLoop();
    }
  });
  ensure(physics.weakShots.every((shot) => shot.state === 'ready' && shot.balls === 3 && shot.inLane && shot.score === 0), `Pinball cobró una bola que no salió del lanzador (${JSON.stringify(physics)})`);
  ensure(physics.heldCharge === 1 && physics.fullLaunch.entered && physics.fullLaunch.balls === 3, `Pinball no sostuvo la carga o falló el lanzamiento completo (${JSON.stringify(physics)})`);
  ensure(physics.flips.every((flip) => flip.vy < -200 && ['x', 'y', 'vx', 'vy'].every((key) => Math.abs(flip[key] - physics.flips[0][key]) < 0.001)), `El golpe de Pinball depende del FPS (${JSON.stringify(physics.flips)})`);
  ensure(physics.unattended.every((run) => run.state !== 'playing'), `Pinball dejó la bola rebotando sin fin (${JSON.stringify(physics.unattended)})`);
  ensure(physics.cradle.state === 'playing' && physics.cradle.speed < 5 && physics.cradle.x < 200, `Pinball no permitió atrapar la bola con la paleta (${JSON.stringify(physics.cradle)})`);
  ensure(physics.aim[1].speed > physics.aim[0].speed + 300 && physics.aim.every((shot) => shot.speed > 500), `Pinball no transmitió la velocidad de la paleta según el punto de contacto (${JSON.stringify(physics.aim)})`);

  await canvas.focus();
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('ArrowRight');
  try {
    const both = await canvas.evaluate((node) => {
      const app = node.closest('[data-pinball-root]')._pinballApp;
      return app.isLeftPressed() && app.isRightPressed();
    });
    ensure(both, 'Pinball no permitió activar las dos paletas a la vez');
    await page.keyboard.up('ArrowLeft');
    const rightOnly = await canvas.evaluate((node) => {
      const app = node.closest('[data-pinball-root]')._pinballApp;
      return !app.isLeftPressed() && app.isRightPressed();
    });
    ensure(rightOnly, 'Soltar la paleta izquierda también soltó la derecha');
  } finally {
    await page.keyboard.up('ArrowLeft');
    await page.keyboard.up('ArrowRight');
  }
  await exercisePinballCanvasPlunger(page, canvas);

  return 'Pinball: resorte arrastrable, carga proporcional y sostenida, reintento sin perder bola, física 30/60/120 FPS, paletas simultáneas, drenaje, pausa y sonido';
}

async function exercisePinballCanvasPlunger(page, canvas, cdp = null) {
  const geometry = await canvas.evaluate((node) => {
    const app = node.closest('[data-pinball-root]')._pinballApp;
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const left = rect.left + Number.parseFloat(style.borderLeftWidth);
    const top = rect.top + Number.parseFloat(style.borderTopWidth);
    const width = rect.width - Number.parseFloat(style.borderLeftWidth) - Number.parseFloat(style.borderRightWidth);
    const height = rect.height - Number.parseFloat(style.borderTopWidth) - Number.parseFloat(style.borderBottomWidth);
    const mappedCorner = app.canvasPoint({ clientX: left + width, clientY: top + height });
    return { left, top, width, height, mappedCorner };
  });
  ensure(Math.abs(geometry.mappedCorner.x - 520) < 0.1 && Math.abs(geometry.mappedCorner.y - 700) < 0.1, `El resorte no respetó la escala y los bordes del canvas (${JSON.stringify(geometry)})`);
  const point = (pull) => ({
    x: geometry.left + (470 / 520) * geometry.width,
    y: geometry.top + ((620 + pull) / 700) * geometry.height
  });
  const reset = () => canvas.evaluate((node) => {
    const app = node.closest('[data-pinball-root]')._pinballApp;
    app.clearControls(true);
    app.resetGame({ announce: false });
    app.stopLoop();
  });
  const touchPoint = (pull) => ({ ...point(pull), radiusX: 5, radiusY: 5, force: 1, id: 27 });
  const drag = async (pull, cancelled = false) => {
    await reset();
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint(0)] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touchPoint(pull)] });
    } else {
      await page.mouse.move(point(0).x, point(0).y);
      await page.mouse.down();
      await page.mouse.move(point(pull).x, point(pull).y, { steps: 4 });
    }
    try {
      const held = await canvas.evaluate((node) => {
        const app = node.closest('[data-pinball-root]')._pinballApp;
        const charge = app.charge;
        app.update(0.4);
        const plunger = app.plungerGeometry();
        return {
          state: app.state,
          charge,
          afterHold: app.charge,
          headY: plunger.headY,
          ballBottom: app.ball.y + app.ball.r,
          meter: Number(app.root.querySelector('.xp-pinball-meter').getAttribute('aria-valuenow'))
        };
      });
      ensure(held.state === 'charging' && held.charge > 0 && Math.abs(held.afterHold - held.charge) < 0.001, `El resorte siguió cargando con el arrastre quieto (${JSON.stringify(held)})`);
      ensure(Math.abs(held.ballBottom - held.headY) < 0.5 && held.headY > 641.5, `La bola perdió el apoyo del resorte al tirar (${JSON.stringify(held)})`);
      ensure(Math.abs(held.meter - Math.round(held.charge * 100)) <= 1, `El indicador no reflejó la carga del arrastre (${JSON.stringify(held)})`);
      return held;
    } finally {
      if (cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: cancelled ? 'touchCancel' : 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.up();
      }
    }
  };
  const readRelease = () => canvas.evaluate((node) => {
    const app = node.closest('[data-pinball-root]')._pinballApp;
    return {
      state: app.state,
      power: app.launchPower,
      vy: app.ball.vy,
      ballInLane: app.ball.inLauncherLane,
      balls: app.balls,
      pressed: app.isPlungerPressed(),
      pointers: app.canvasPointerControls.size
    };
  });
  try {
    const weak = await drag(16);
    const weakRelease = await readRelease();
    const strong = await drag(48);
    const strongRelease = await readRelease();
    ensure(weak.charge < 0.45 && strong.charge > 0.6 && strong.charge > weak.charge + 0.25, `Tirar más del resorte no aumentó la carga (${JSON.stringify({ weak, strong })})`);
    ensure([weakRelease, strongRelease].every((shot) => shot.state === 'playing' && shot.ballInLane && shot.balls === 3 && !shot.pressed && shot.pointers === 0), `Soltar el resorte no lanzó o dejó un control atascado (${JSON.stringify({ weakRelease, strongRelease })})`);
    ensure(strongRelease.power > weakRelease.power + 0.25 && strongRelease.vy < weakRelease.vy - 100, `La distancia de arrastre no controló la fuerza del lanzamiento (${JSON.stringify({ weakRelease, strongRelease })})`);
    if (!cdp) {
      await reset();
      await page.mouse.move(point(0).x, point(0).y);
      await page.mouse.down();
      try {
        const heldCharge = await canvas.evaluate((node) => {
          const app = node.closest('[data-pinball-root]')._pinballApp;
          app.update(0.8);
          return app.charge;
        });
        await page.mouse.move(point(16).x, point(16).y, { steps: 4 });
        const draggedCharge = await canvas.evaluate((node) => node.closest('[data-pinball-root]')._pinballApp.charge);
        ensure(heldCharge > 0.6 && draggedCharge >= heldCharge, `Empezar a arrastrar perdió la carga acumulada al mantener pulsado (${JSON.stringify({ heldCharge, draggedCharge })})`);
      } finally {
        await page.mouse.up();
      }
      const heldRelease = await readRelease();
      ensure(heldRelease.state === 'playing' && heldRelease.power > 0.6 && !heldRelease.pressed && heldRelease.pointers === 0, `El resorte no se soltó limpiamente después de mantener y arrastrar (${JSON.stringify(heldRelease)})`);
    }
    if (cdp) {
      await drag(48, true);
      const cancelled = await readRelease();
      ensure(cancelled.state === 'ready' && cancelled.power === 0 && cancelled.vy === 0 && cancelled.ballInLane && cancelled.balls === 3 && !cancelled.pressed && cancelled.pointers === 0, `Cancelar el arrastre lanzó la bola o dejó el resorte activo (${JSON.stringify(cancelled)})`);
    }
  } finally {
    await reset();
    await canvas.evaluate((node) => node.closest('[data-pinball-root]')._pinballApp.startLoop());
  }
}

async function touchPinballControl(page, cdp, button, selector, control, touchId, holdMs = 0, endType = 'touchEnd') {
  const box = await button.boundingBox();
  ensure(box && box.width > 0 && box.height > 0, `El control tactil ${control} no tiene geometria interactiva`);
  const touchPoint = {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    radiusX: 8,
    radiusY: 8,
    rotationAngle: 0,
    force: 1,
    id: touchId
  };

  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [touchPoint]
  });

  try {
    await page.waitForFunction(({ controlSelector, controlName }) => {
      const node = document.querySelector(`.window[data-window-id="pinball"] ${controlSelector}`);
      const root = node?.closest('[data-pinball-root]');
      const app = root?._pinballApp || root?.closest('.window')?._pinballApp;
      return node?.getAttribute('aria-pressed') === 'true'
        && node.hasAttribute('data-active')
        && app?.pointerSources?.[controlName]?.size > 0;
    }, { controlSelector: selector, controlName: control }, { timeout: 2000 });

    if (holdMs > 0) await page.waitForTimeout(holdMs);
    const pressed = await button.evaluate((node, controlName) => {
      const root = node.closest('[data-pinball-root]');
      const app = root?._pinballApp || root?.closest('.window')?._pinballApp;
      const logicalPressed = controlName === 'left'
        ? app?.isLeftPressed()
        : controlName === 'right'
          ? app?.isRightPressed()
          : app?.isPlungerPressed();
      return {
        ariaPressed: node.getAttribute('aria-pressed'),
        active: node.hasAttribute('data-active'),
        pointerSources: app?.pointerSources?.[controlName]?.size ?? -1,
        logicalPressed,
        gameState: app?.state,
        charge: app?.charge,
        meter: Number(root?.querySelector('.xp-pinball-meter')?.getAttribute('aria-valuenow'))
      };
    }, control);
    ensure(pressed.ariaPressed === 'true' && pressed.active && pressed.pointerSources > 0 && pressed.logicalPressed, `Pinball no activo ${control} con touchStart (${JSON.stringify(pressed)})`);
    if (control === 'plunger') {
      ensure(pressed.gameState === 'charging' && pressed.charge > 0 && pressed.meter > 0, `El lanzador no cargo durante touchStart (${JSON.stringify(pressed)})`);
    }
  } finally {
    await cdp.send('Input.dispatchTouchEvent', {
      type: endType,
      touchPoints: []
    });
  }

  await page.waitForFunction(({ controlSelector, controlName }) => {
    const node = document.querySelector(`.window[data-window-id="pinball"] ${controlSelector}`);
    const root = node?.closest('[data-pinball-root]');
    const app = root?._pinballApp || root?.closest('.window')?._pinballApp;
    return node?.getAttribute('aria-pressed') === 'false'
      && !node.hasAttribute('data-active')
      && app?.pointerSources?.[controlName]?.size === 0;
  }, { controlSelector: selector, controlName: control }, { timeout: 2000 });

  const released = await button.evaluate((node, controlName) => {
    const root = node.closest('[data-pinball-root]');
    const app = root?._pinballApp || root?.closest('.window')?._pinballApp;
    const logicalPressed = controlName === 'left'
      ? app?.isLeftPressed()
      : controlName === 'right'
        ? app?.isRightPressed()
        : app?.isPlungerPressed();
    return {
      ariaPressed: node.getAttribute('aria-pressed'),
      active: node.hasAttribute('data-active'),
      pointerSources: app?.pointerSources?.[controlName]?.size ?? -1,
      logicalPressed,
      gameState: app?.state,
      launchPower: app?.launchPower,
      ballInLauncherLane: app?.ball?.inLauncherLane
    };
  }, control);
  ensure(released.ariaPressed === 'false' && !released.active && released.pointerSources === 0 && !released.logicalPressed, `Pinball dejo ${control} activo despues de touchEnd (${JSON.stringify(released)})`);
  return released;
}

const PINBALL_BOARD_WIDTH = 520;
const PINBALL_BOARD_HEIGHT = 700;
const PINBALL_RATIO_TOLERANCE = 0.005;
const PINBALL_MOBILE_VIEWPORTS = [
  { width: 375, height: 600 },
  { width: 390, height: 664 },
  { width: 390, height: 745 },
  { width: 430, height: 739, exerciseTouch: true },
  { width: 430, height: 824 },
  { width: 390, height: 844 }
];

async function auditMobilePinballViewport(browser, baseUrl, viewportCase) {
  const context = await browser.newContext({
    viewport: { width: viewportCase.width, height: viewportCase.height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2
  });

  try {
    await context.addInitScript(() => {
      try {
        localStorage.setItem('zarateXP_session', 'active');
      } catch (error) {
        // about:blank no expone localStorage; la misma inicializacion se repite al navegar.
      }
    });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.appManager?.windowManager), null, { timeout: 12000 });

    if (viewportCase.exerciseTouch) {
      const trayClippy = page.locator('.tray-clippy-icon');
      ensure(await trayClippy.count() === 1 && await trayClippy.isHidden(), 'El icono de Clippy en la bandeja no quedo oculto en un dispositivo movil real');

      await page.evaluate(() => window.zarateXP.clippyManager.showWelcome());
      await page.waitForTimeout(650);
      ensure(await page.locator('clippy-character').count() === 0, 'showWelcome creo un host de Clippy en movil');
      await page.evaluate(() => window.zarateXP.clippyManager.showTip(0));
      await page.waitForTimeout(650);
      ensure(await page.locator('clippy-character').count() === 0, 'showTip creo un host de Clippy en movil');
    }

    const appWindow = await openApp(page, 'pinball');
    const root = appWindow.locator('[data-pinball-root]');
    const canvas = appWindow.locator('[data-pinball-canvas]');
    const touchPad = appWindow.locator('.xp-pinball-pad');
    await canvas.waitFor({ state: 'visible', timeout: 12000 });
    await touchPad.waitFor({ state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => {
      const rootNode = document.querySelector('.window[data-window-id="pinball"] [data-pinball-root]');
      return Boolean(rootNode?._pinballApp || rootNode?.closest('.window')?._pinballApp);
    }, null, { timeout: 12000 });
    await waitForWindowAnimation(page, 'pinball');

    const mobileLayout = await appWindow.evaluate((windowNode, board) => {
      const rootNode = windowNode.querySelector('[data-pinball-root]');
      const windowBody = windowNode.querySelector('.window-body');
      const tableWrap = rootNode?.querySelector('.xp-pinball-table-wrap');
      const canvasStage = rootNode?.querySelector('.xp-pinball-canvas-stage');
      const canvasNode = rootNode?.querySelector('[data-pinball-canvas]');
      const pad = rootNode?.querySelector('.xp-pinball-pad');
      const app = rootNode?._pinballApp || rootNode?.closest('.window')?._pinballApp;
      const requiredButtons = [
        rootNode?.querySelector('[data-pinball-left]'),
        rootNode?.querySelector('[data-pinball-plunger]'),
        rootNode?.querySelector('[data-pinball-right]')
      ];
      if (!rootNode || !windowBody || !tableWrap || !canvasStage || !canvasNode || !pad || !app || requiredButtons.some((button) => !button)) {
        return { complete: false };
      }

      const bodyRect = windowBody.getBoundingClientRect();
      const wrapRect = tableWrap.getBoundingClientRect();
      const stageRect = canvasStage.getBoundingClientRect();
      const canvasRect = canvasNode.getBoundingClientRect();
      const padRect = pad.getBoundingClientRect();
      const taskbarTop = document.querySelector('.taskbar')?.getBoundingClientRect().top ?? window.innerHeight;
      const visualViewportRect = {
        left: window.visualViewport?.offsetLeft ?? 0,
        top: window.visualViewport?.offsetTop ?? 0,
        right: (window.visualViewport?.offsetLeft ?? 0) + (window.visualViewport?.width ?? window.innerWidth),
        bottom: (window.visualViewport?.offsetTop ?? 0) + (window.visualViewport?.height ?? window.innerHeight)
      };
      const usableViewportRect = {
        ...visualViewportRect,
        bottom: Math.min(visualViewportRect.bottom, taskbarTop)
      };
      const contains = (outer, inner, tolerance = 1) => inner.width > 0 && inner.height > 0
        && inner.left >= outer.left - tolerance
        && inner.right <= outer.right + tolerance
        && inner.top >= outer.top - tolerance
        && inner.bottom <= outer.bottom + tolerance;
      const clipRect = {
        left: Math.max(stageRect.left, wrapRect.left, bodyRect.left, usableViewportRect.left),
        top: Math.max(stageRect.top, wrapRect.top, bodyRect.top, usableViewportRect.top),
        right: Math.min(stageRect.right, wrapRect.right, bodyRect.right, usableViewportRect.right),
        bottom: Math.min(stageRect.bottom, wrapRect.bottom, bodyRect.bottom, usableViewportRect.bottom)
      };

      const canvasStyle = getComputedStyle(canvasNode);
      const borderLeft = Number.parseFloat(canvasStyle.borderLeftWidth) || 0;
      const borderRight = Number.parseFloat(canvasStyle.borderRightWidth) || 0;
      const borderTop = Number.parseFloat(canvasStyle.borderTopWidth) || 0;
      const borderBottom = Number.parseFloat(canvasStyle.borderBottomWidth) || 0;
      const canvasContentRect = {
        left: canvasRect.left + borderLeft,
        top: canvasRect.top + borderTop,
        right: canvasRect.right - borderRight,
        bottom: canvasRect.bottom - borderBottom,
        width: canvasRect.width - borderLeft - borderRight,
        height: canvasRect.height - borderTop - borderBottom
      };
      const intrinsicRatio = canvasNode.width / canvasNode.height;
      const renderedRatio = canvasContentRect.width / canvasContentRect.height;
      const ratioError = Math.abs((renderedRatio / intrinsicRatio) - 1);
      const visibleContentBottom = Math.min(canvasContentRect.bottom, clipRect.bottom);
      const logicalVisibleBottom = Math.max(0, Math.min(
        board.height,
        ((visibleContentBottom - canvasContentRect.top) / canvasContentRect.height) * board.height
      ));
      const logicalToPixelRect = (bounds) => ({
        left: canvasContentRect.left + (bounds.left / board.width) * canvasContentRect.width,
        right: canvasContentRect.left + (bounds.right / board.width) * canvasContentRect.width,
        top: canvasContentRect.top + (bounds.top / board.height) * canvasContentRect.height,
        bottom: canvasContentRect.top + (bounds.bottom / board.height) * canvasContentRect.height,
        width: ((bounds.right - bounds.left) / board.width) * canvasContentRect.width,
        height: ((bounds.bottom - bounds.top) / board.height) * canvasContentRect.height
      });
      const flipperBounds = ['left', 'right'].map((side) => {
        const segment = app.flipperSegment(side);
        return logicalToPixelRect({
          left: Math.min(segment.a.x, segment.b.x) - segment.thickness,
          right: Math.max(segment.a.x, segment.b.x) + segment.thickness,
          top: Math.min(segment.a.y, segment.b.y) - segment.thickness,
          bottom: Math.max(segment.a.y, segment.b.y) + segment.thickness
        });
      });
      const scrollingElement = document.scrollingElement;
      const scrollSurfaces = [scrollingElement, windowBody, rootNode].filter(Boolean);
      const containment = {
        stage: contains(stageRect, canvasRect),
        wrap: contains(wrapRect, canvasRect),
        body: contains(bodyRect, canvasRect),
        visualViewport: contains(usableViewportRect, canvasRect)
      };

      return {
        complete: true,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          visualWidth: window.visualViewport?.width ?? window.innerWidth,
          visualHeight: window.visualViewport?.height ?? window.innerHeight,
          usableBottom: usableViewportRect.bottom
        },
        hasTouch: navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches,
        buttonCount: pad.querySelectorAll('button').length,
        padVisible: getComputedStyle(pad).display !== 'none'
          && contains(wrapRect, padRect)
          && contains(bodyRect, padRect)
          && contains(usableViewportRect, padRect),
        canvasContained: Object.values(containment).every(Boolean),
        containment,
        ratioError,
        ratioWithinTolerance: Number.isFinite(ratioError) && ratioError <= board.ratioTolerance,
        logicalVisibleBottom,
        bottomEdgeVisible: logicalVisibleBottom >= board.height - 1,
        flippersComplete: flipperBounds.every((bounds) => contains(clipRect, bounds)),
        targetsLargeEnough: requiredButtons.every((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width >= 43.5 && rect.height >= 43.5;
        }),
        noVerticalScroll: scrollSurfaces.every((surface) => surface.scrollHeight <= surface.clientHeight + 1 && Math.abs(surface.scrollTop) <= 1),
        canvas: { top: canvasRect.top, bottom: canvasRect.bottom, width: canvasRect.width, height: canvasRect.height },
        canvasContent: canvasContentRect,
        clip: clipRect,
        pad: { top: padRect.top, bottom: padRect.bottom, width: padRect.width, height: padRect.height },
        body: { top: bodyRect.top, bottom: bodyRect.bottom, scrollHeight: windowBody.scrollHeight, clientHeight: windowBody.clientHeight },
        root: { scrollHeight: rootNode.scrollHeight, clientHeight: rootNode.clientHeight },
        flippers: flipperBounds,
        buttons: requiredButtons.map((button) => {
          const rect = button.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        })
      };
    }, {
      width: PINBALL_BOARD_WIDTH,
      height: PINBALL_BOARD_HEIGHT,
      ratioTolerance: PINBALL_RATIO_TOLERANCE
    });

    const caseLabel = `${viewportCase.width}x${viewportCase.height}`;
    ensure(mobileLayout.complete && mobileLayout.hasTouch, `El contexto movil ${caseLabel} no expuso touch real (${JSON.stringify(mobileLayout)})`);
    ensure(mobileLayout.buttonCount === 3 && mobileLayout.targetsLargeEnough, `El dock de Pinball no expuso tres controles de al menos 44 px en ${caseLabel} (${JSON.stringify(mobileLayout)})`);
    ensure(mobileLayout.padVisible && mobileLayout.canvasContained, `Canvas o dock de Pinball quedaron recortados en ${caseLabel} (${JSON.stringify(mobileLayout)})`);
    ensure(mobileLayout.ratioWithinTolerance, `El canvas de Pinball deformo la relacion 520:700 en ${caseLabel} (${JSON.stringify(mobileLayout)})`);
    ensure(mobileLayout.logicalVisibleBottom >= PINBALL_BOARD_HEIGHT - 1 && mobileLayout.bottomEdgeVisible, `El borde inferior del tablero no quedo visible en ${caseLabel} (${JSON.stringify(mobileLayout)})`);
    ensure(mobileLayout.flippersComplete, `Los flippers no quedaron completamente visibles en ${caseLabel} (${JSON.stringify(mobileLayout)})`);
    ensure(mobileLayout.noVerticalScroll, `Pinball genero scroll vertical en ${caseLabel} (${JSON.stringify(mobileLayout)})`);

    if (viewportCase.exerciseTouch) {
      const cdp = await context.newCDPSession(page);
      await touchPinballControl(page, cdp, appWindow.locator('[data-pinball-left]'), '[data-pinball-left]', 'left', 11);
      await touchPinballControl(page, cdp, appWindow.locator('[data-pinball-right]'), '[data-pinball-right]', 'right', 12);
      const simultaneousPoints = [];
      for (const [index, side] of ['left', 'right'].entries()) {
        const box = await appWindow.locator(`[data-pinball-${side}]`).boundingBox();
        simultaneousPoints.push({ x: box.x + box.width / 2, y: box.y + box.height / 2, radiusX: 8, radiusY: 8, force: 1, id: 21 + index });
      }
      try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: simultaneousPoints.slice(0, 1) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: simultaneousPoints });
        const both = await root.evaluate((node) => node._pinballApp.isLeftPressed() && node._pinballApp.isRightPressed());
        ensure(both, 'Pinball no activó las dos paletas con dos dedos');
        // CDP enumera los dedos que se levantan, no los que siguen apoyados.
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: simultaneousPoints.slice(0, 1) });
        const rightOnly = await root.evaluate((node) => !node._pinballApp.isLeftPressed() && node._pinballApp.isRightPressed());
        ensure(rightOnly, 'Levantar un dedo soltó ambas paletas de Pinball');
      } finally {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      await root.evaluate((rootNode) => {
        const app = rootNode._pinballApp || rootNode.closest('.window')?._pinballApp;
        app.resetGame({ announce: false });
      });
      const plungerReleased = await touchPinballControl(page, cdp, appWindow.locator('[data-pinball-plunger]'), '[data-pinball-plunger]', 'plunger', 13, 160);
      ensure(plungerReleased.gameState === 'playing' && plungerReleased.launchPower >= 0.3 && plungerReleased.ballInLauncherLane, `El lanzador no disparo la bola al soltar el control tactil (${JSON.stringify(plungerReleased)})`);
      await root.evaluate((rootNode) => rootNode._pinballApp.resetGame({ announce: false }));
      const cancelled = await touchPinballControl(page, cdp, appWindow.locator('[data-pinball-plunger]'), '[data-pinball-plunger]', 'plunger', 14, 160, 'touchCancel');
      ensure(cancelled.gameState === 'ready' && cancelled.launchPower === 0 && cancelled.ballInLauncherLane, `Cancelar el toque lanzó la bola (${JSON.stringify(cancelled)})`);
      await exercisePinballCanvasPlunger(page, canvas, cdp);
      ensure(await page.locator('clippy-character').count() === 0, 'Clippy reaparecio durante la sesion movil');
    }

    return caseLabel;
  } finally {
    await context.close();
  }
}

async function exerciseMobileClippyAndPinball(browser, baseUrl) {
  const auditedViewports = [];
  for (const viewportCase of PINBALL_MOBILE_VIEWPORTS) {
    auditedViewports.push(await auditMobilePinballViewport(browser, baseUrl, viewportCase));
  }
  return `Movil real: Clippy deshabilitado y Pinball completo en ${auditedViewports.join(', ')}, con dos paletas simultáneas, resorte arrastrable y cancelación táctil`;
}

async function exerciseDeepLinks(browser, baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${baseUrl}/#cv`, { waitUntil: 'domcontentloaded' });
    await page.locator('#windows-container .window[data-window-id="resume"]').waitFor({ state: 'visible', timeout: 12000 });
    ensure(await page.locator('#boot-screen').isHidden(), 'El link directo #cv mostró la introducción');
    await page.evaluate(() => { window.location.hash = '#proyectos'; });
    await page.locator('#windows-container .window[data-window-id="projects"]').waitFor({ state: 'visible', timeout: 12000 });
    ensure(errors.length === 0, `Los links directos produjeron errores (${errors.join(' | ')})`);
    return 'Links directos: #cv abre el CV sin introducción y #proyectos abre su ventana al cambiar el hash';
  } finally {
    await context.close();
  }
}

async function exerciseMalformedDeepLinks(browser, baseUrl) {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    // This journey never submits contact forms; block all external traffic anyway.
    await context.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl
      ? route.continue() : route.abort('blockedbyclient'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().includes('Boot error')) errors.push(message.text());
    });
    try {
      await page.goto(`${baseUrl}/#%E0%A4%A`, { waitUntil: 'domcontentloaded' });
      const login = page.locator('#login-screen .right .back-gradient');
      await login.waitFor({ state: 'visible', timeout: 12000 });
      await login.focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => Boolean(window.zarateXP?.appManager?.windowManager), null, { timeout: 12000 });
      await page.locator('.desktop').waitFor({ state: 'visible', timeout: 12000 });
      for (const invalid of ['#%', '#%FF']) {
        await page.evaluate((hash) => { window.location.hash = hash; }, invalid);
        // Wait for the hashchange task before testing a subsequent valid link.
        await page.waitForTimeout(100);
        await page.evaluate(() => { window.location.hash = '#cv'; });
        const resume = page.locator('#windows-container .window[data-window-id="resume"]');
        await resume.waitFor({ state: 'visible', timeout: 12000 });
        await resume.locator('.close-btn').focus();
        await page.keyboard.press('Enter');
        await resume.waitFor({ state: 'detached', timeout: 12000 });
      }
      ensure(errors.length === 0, `El hash malformado interrumpió el arranque o la navegación (${errors.join(' | ')})`);
    } finally {
      await context.close();
    }
  }
  return 'Links malformados: arranque, entrada con teclado y recuperación a #cv en escritorio y móvil';
}

async function main() {
  const server = await createStaticServer();
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const consoleErrors = [];
  const failedRequests = [];
  const successfulMusic = new Set();

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  page.on('response', (response) => {
    const pathname = new URL(response.url()).pathname;
    if (pathname.includes('/assets/music/') && [200, 206].includes(response.status())) {
      successfulMusic.add(pathname);
    }
  });
  page.on('requestfailed', (request) => {
    const url = request.url();
    const errorText = request.failure()?.errorText || 'failed';
    const pathname = new URL(url).pathname;
    const isPortfolioMusic = pathname.includes('/assets/music/');
    const isBenignAbort = errorText === 'net::ERR_ABORTED'
      && (/\.pdf$/i.test(pathname) || (/\.mp3$/i.test(pathname) && !isPortfolioMusic));
    if (url.startsWith(baseUrl)) {
      if (!isBenignAbort) failedRequests.push({ text: `${errorText} ${url}`, pathname, isPortfolioMusic });
    }
  });

  try {
    await installApiFixtures(page);
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => localStorage.setItem('zarateXP_session', 'active'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.desktop', { state: 'visible', timeout: 12000 });
    await page.waitForFunction(() => Boolean(window.zarateXP?.appManager?.windowManager), null, { timeout: 12000 });

    const exercised = [];
    exercised.push(await exerciseClippy(page));
    exercised.push(await exerciseResponsiveDesktop(browser, baseUrl));
    exercised.push(await exerciseDesktopActions(browser, baseUrl));
    exercised.push(await exerciseBootSkip(browser, baseUrl));
    exercised.push(await exerciseDeepLinks(browser, baseUrl));
    exercised.push(await exerciseMalformedDeepLinks(browser, baseUrl));

    const positioning = await page.evaluate(() => {
      const schema = JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent || '{}');
      return {
        headline: document.querySelector('.user-title')?.textContent.trim(),
        jobTitle: schema.jobTitle,
        description: schema.description
      };
    });
    const expectedHeadline = 'AI Solution Architect en ACSYS | Software, Data & AI Solutions';
    ensure(positioning.headline === expectedHeadline, 'El titular profesional visible no refleja el rol actual');
    ensure(positioning.jobTitle === 'AI Solution Architect', 'El Schema.org no refleja el rol actual');
    ensure(/enterprise AI architecture/i.test(positioning.description || ''), 'El perfil no describe el foco actual de arquitectura de IA');
    const defaultDesktopOrder = await page.locator('.desktop-icons > .desktop-icon').evaluateAll((icons) => icons.slice(0, 6).map((icon) => icon.dataset.programName));
    ensure(defaultDesktopOrder.join(',') === 'recruiter-route,media-player,resume,projects,contact,documents', `El escritorio inicial no priorizó el recorrido recruiter (${defaultDesktopOrder.join(',')})`);

    const expectedWindows = new Set(['my-computer', 'about-me', 'projects', 'pdf-studio', 'contact', 'certificates', 'recruiter-route', 'github-activity', 'api-center', 'n8n-flows', 'winamp', 'solitaire', 'minesweeper', 'pinball', 'paint']);
    exercised.push(await exerciseMyComputer(page));
    exercised.push(await exerciseStartMenuAndPaint(page));
    exercised.push(await exerciseProjectExplorer(page));
    exercised.push(await exerciseMlopsLifecycle(page));
    for (const appId of ['about-me', 'projects', 'pdf-studio', 'contact']) await openApp(page, appId);

    exercised.push(await exerciseCertificates(page));
    exercised.push(await exerciseGitHubActivity(page));
    exercised.push(await exerciseRejectedGitHubActivity(browser, baseUrl));
    exercised.push(await exerciseApiCenter(page));
    exercised.push(await exerciseWinamp(page));
    exercised.push(await exerciseSolitaire(page));
    exercised.push(await exerciseMinesweeper(page));
    exercised.push(await exercisePinball(page));
    exercised.push(await exerciseMobileClippyAndPinball(browser, baseUrl));

    const openedWindows = await page.locator('#windows-container .window').evaluateAll((nodes) => nodes.map((node) => node.dataset.windowId));
    const missingWindows = [...expectedWindows].filter((id) => !openedWindows.includes(id));
    const unresolvedFailures = failedRequests.filter((failure) => {
      return !failure.isPortfolioMusic || !successfulMusic.has(failure.pathname);
    });

    if (missingWindows.length || consoleErrors.length || unresolvedFailures.length) {
      if (missingWindows.length) console.error(`Missing windows: ${missingWindows.join(', ')}`);
      if (consoleErrors.length) console.error(`Console errors:\n${consoleErrors.join('\n')}`);
      if (unresolvedFailures.length) console.error(`Failed local requests:\n${unresolvedFailures.map((failure) => failure.text).join('\n')}`);
      process.exitCode = 1;
      return;
    }

    console.log(`Smoke browser check passed: opened ${openedWindows.length} windows at ${baseUrl}`);
    exercised.forEach((result) => console.log(`- ${result}`));
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
