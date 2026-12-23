import { chromium } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';

const diagnosticsPath = fileURLToPath(new URL('../preview/spectrum-diagnostics.html', import.meta.url));
const browser = await chromium.launch({
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio'
  ]
});

try {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error('PAGE_ERROR:', error.message));

  await page.goto(pathToFileURL(diagnosticsPath).href);
  await page.locator('#run').click();

  await page.waitForFunction(() => {
    const summary = document.querySelector('#summary')?.textContent || '';
    return summary.startsWith('Diagnóstico completado:') ||
      summary.startsWith('Diagnóstico incompleto:');
  }, null, { timeout: 45000 });

  const summary = (await page.locator('#summary').innerText()).trim();
  const rows = await page.locator('#results tr').allInnerTexts();

  console.log('SPECTRUM_DIAGNOSTICS_SUMMARY:', summary);
  for (const row of rows) console.log('SPECTRUM_DIAGNOSTICS_ROW:', row);

  if (!summary.startsWith('Diagnóstico completado: todas las comprobaciones pasaron.')) {
    throw new Error('Las pruebas de SPECTRUM no pasaron completamente.');
  }
} finally {
  await browser.close();
}
