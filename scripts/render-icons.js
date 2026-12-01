// Vyrenderuje PNG ikony z public/icons/logo.svg (dev skript, potrebuje Playwright + Chromium).
// Použitie: node scripts/render-icons.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const dir = path.join(__dirname, '..', 'public', 'icons');
const svg = fs.readFileSync(path.join(dir, 'logo.svg'), 'utf8');
// Maskable/Apple verzia: bez zaoblených rohov (systém si ich orezáva sám).
const square = svg.replace(/rx="112"/, 'rx="0"');

const targets = [
  ['icon-512.png', 512, svg],
  ['icon-192.png', 192, svg],
  ['maskable-512.png', 512, square],
  ['apple-touch-icon.png', 180, square],
  ['favicon-32.png', 32, svg],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, size, src] of targets) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${src.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`
    );
    await page.screenshot({ path: path.join(dir, name), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log('ok', name);
  }
  await browser.close();
})();
