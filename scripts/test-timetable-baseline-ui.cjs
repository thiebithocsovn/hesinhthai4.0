const { chromium } = require('playwright');
const XLSX = require('xlsx');
const assert = require('node:assert/strict');
(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { host: '127.0.0.1', port: 3299, strictPort: true, hmr: false } });
  await vite.listen();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('http://127.0.0.1:3299/hesinhthai4.0/scripts/fixtures/timetable-preview.html');
    await page.getByRole('button', { name: 'Mở menu thời khóa biểu' }).click();
    await page.getByRole('button', { name: 'Trợ lý thời khóa biểu', exact: true }).click();
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['Thứ', 'Tiết', 'Lớp', 'Môn', 'Giáo viên'],
      ['T2', 1, '8A', 'Toán', 'Cô Hương'],
      ['T4', 2, '8A', 'Toán', 'Cô Hương'],
      ['T6', 2, '8A', 'Tin học', 'Thầy Tuấn'],
    ]), 'TKB goc');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Tải lên Excel', exact: true }).click()]);
    await picker.setFiles({ name: 'TKB-tuan-1.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) });
    await page.getByRole('dialog').getByText(/3 tiết lịch gốc để đối chiếu/).waitFor();
    await page.getByRole('button', { name: 'Áp dụng nhập và thay dữ liệu hiện tại', exact: true }).click();
    await page.locator('#timetable-agent-command').fill('Cô Hương nghỉ thứ Hai tiết 1');
    await page.getByText('Xem trước thay đổi (chưa áp dụng)', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Xác nhận và xếp lịch', exact: true }).click();
    await page.getByText(/Giữ nguyên 2\/3 tiết/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Xuất Excel', exact: true }).isEnabled(), true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, 'Timetable must fit mobile width');
    assert.deepEqual(errors, []);
    console.info('Mobile timetable UI: Excel import, preview, confirm, Web Worker solve, comparison and export gate passed.');
  } finally {
    await browser?.close();
    await vite.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
