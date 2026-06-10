import { storage } from './storage';
import PDFDocument from 'pdfkit';

export async function generateOrdersCSV(days: number = 30): Promise<string> {
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  const orders = await storage.getOrders({ startDate });
  
  const headers = ['Ordre-ID', 'Dato', 'Kunde', 'Telefon', 'E-post', 'Adresse', 'Postnr', 'By', 'Beløp (NOK)', 'Status', 'WooCommerce-status', 'Svindelscore', 'UTM-kilde', 'UTM-medium', 'UTM-kampanje'];
  const rows = orders.map(o => [
    o.id,
    o.createdAt ? new Date(o.createdAt).toISOString().split('T')[0] : '',
    `${o.firstName} ${o.lastName}`,
    o.phone || '',
    o.email || '',
    o.address || '',
    o.zipCode || '',
    o.city || '',
    (o.orderValue || 0).toString(),
    o.status || '',
    o.wooStatus || '',
    o.fraudScore?.toString() || '0',
    o.utmSource || '',
    o.utmMedium || '',
    o.utmCampaign || '',
  ]);
  
  return [headers.join(','), ...rows.map(r => r.map(cell => `"${(cell || '').replace(/"/g, '""')}"`).join(','))].join('\n');
}

export async function generateAnalyticsCSV(days: number = 30): Promise<string> {
  const overview = await storage.getAnalyticsOverview(days);
  const orderStats = await storage.getOrderStats(days);
  
  let csv = 'Metrikk,Verdi\n';
  csv += `Sidevisninger,${overview.totalPageViews}\n`;
  csv += `Unike besøkende,${overview.uniqueVisitors}\n`;
  csv += `Konverteringer,${overview.totalConversions}\n`;
  csv += `Konverteringsrate,${(overview.conversionRate * 100).toFixed(1)}%\n`;
  csv += `Totale ordrer,${orderStats.totalOrders}\n`;
  csv += `Fullførte ordrer,${orderStats.completedOrders}\n`;
  csv += `Total omsetning (NOK),${orderStats.totalRevenue}\n`;
  csv += `Gjennomsnittlig ordreverdi (NOK),${orderStats.averageOrderValue}\n`;
  csv += '\nTopp trafikkilder\n';
  csv += 'Kilde,Antall\n';
  overview.topSources.forEach(s => {
    csv += `"${s.source}",${s.count}\n`;
  });
  csv += '\nTopp sider\n';
  csv += 'Side,Visninger\n';
  overview.topPages.forEach(p => {
    csv += `"${p.url}",${p.count}\n`;
  });
  csv += '\nOrdrer per status\n';
  csv += 'Status,Antall\n';
  orderStats.ordersByStatus.forEach(s => {
    csv += `"${s.status}",${s.count}\n`;
  });
  csv += '\nOrdrer per kilde\n';
  csv += 'Kilde,Antall,Omsetning (NOK)\n';
  orderStats.ordersBySource.forEach(s => {
    csv += `"${s.source}",${s.count},${s.revenue}\n`;
  });
  
  return csv;
}

export async function generateDashboardHTML(days: number = 30): Promise<string> {
  const overview = await storage.getAnalyticsOverview(days);
  const orderStats = await storage.getOrderStats(days);
  const funnelStats = await storage.getFunnelStats(days);
  
  const dateStr = new Date().toLocaleDateString('nb-NO', { year: 'numeric', month: 'long', day: 'numeric' });
  
  return `<!DOCTYPE html>
<html lang="nb">
<head>
  <meta charset="UTF-8">
  <title>Ditt Produkt Dashboard-rapport - ${dateStr}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Helvetica Neue', Arial, sans-serif; color: #1a1a2e; padding: 40px; max-width: 900px; margin: 0 auto; }
    h1 { color: #D4AF37; font-size: 28px; margin-bottom: 8px; }
    h2 { color: #333; font-size: 18px; margin: 32px 0 16px; border-bottom: 2px solid #D4AF37; padding-bottom: 8px; }
    .subtitle { color: #666; font-size: 14px; margin-bottom: 32px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 32px; }
    .kpi { background: #f8f8f0; border: 1px solid #e8e0d0; border-radius: 8px; padding: 20px; text-align: center; }
    .kpi-value { font-size: 32px; font-weight: bold; color: #D4AF37; }
    .kpi-label { font-size: 12px; color: #666; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.5px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; }
    th { background: #1a1a2e; color: #D4AF37; text-align: left; padding: 10px 12px; font-size: 13px; }
    td { padding: 8px 12px; border-bottom: 1px solid #eee; font-size: 13px; }
    tr:nth-child(even) td { background: #fafaf5; }
    .footer { margin-top: 40px; text-align: center; color: #999; font-size: 11px; border-top: 1px solid #eee; padding-top: 16px; }
    @media print { body { padding: 20px; } }
  </style>
</head>
<body>
  <h1>Ditt Produkt™ Dashboard</h1>
  <div class="subtitle">Rapport generert ${dateStr} · Siste ${days} dager</div>
  
  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-value">${overview.totalPageViews.toLocaleString('nb-NO')}</div><div class="kpi-label">Sidevisninger</div></div>
    <div class="kpi"><div class="kpi-value">${overview.uniqueVisitors.toLocaleString('nb-NO')}</div><div class="kpi-label">Unike besøkende</div></div>
    <div class="kpi"><div class="kpi-value">${orderStats.totalOrders}</div><div class="kpi-label">Ordrer</div></div>
    <div class="kpi"><div class="kpi-value">${orderStats.totalRevenue.toLocaleString('nb-NO')} kr</div><div class="kpi-label">Omsetning</div></div>
  </div>
  
  <h2>Konvertering</h2>
  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-value">${(overview.conversionRate * 100).toFixed(1)}%</div><div class="kpi-label">Konverteringsrate</div></div>
    <div class="kpi"><div class="kpi-value">${orderStats.averageOrderValue} kr</div><div class="kpi-label">Gj.snitt ordre</div></div>
    <div class="kpi"><div class="kpi-value">${orderStats.completedOrders}</div><div class="kpi-label">Fullført</div></div>
    <div class="kpi"><div class="kpi-value">${orderStats.failedOrders}</div><div class="kpi-label">Feilet</div></div>
  </div>

  <h2>Ordrer per status</h2>
  <table>
    <thead><tr><th>Status</th><th>Antall</th></tr></thead>
    <tbody>${orderStats.ordersByStatus.map(s => `<tr><td>${s.status}</td><td>${s.count}</td></tr>`).join('')}</tbody>
  </table>
  
  <h2>Topp trafikkilder</h2>
  <table>
    <thead><tr><th>Kilde</th><th>Besøk</th></tr></thead>
    <tbody>${overview.topSources.map(s => `<tr><td>${s.source}</td><td>${s.count}</td></tr>`).join('')}</tbody>
  </table>
  
  <h2>Ordrer per kilde</h2>
  <table>
    <thead><tr><th>Kilde</th><th>Ordrer</th><th>Omsetning</th></tr></thead>
    <tbody>${orderStats.ordersBySource.map(s => `<tr><td>${s.source}</td><td>${s.count}</td><td>${s.revenue} kr</td></tr>`).join('')}</tbody>
  </table>
  
  <h2>Populære sider</h2>
  <table>
    <thead><tr><th>Side</th><th>Visninger</th></tr></thead>
    <tbody>${overview.topPages.map(p => `<tr><td>${p.url}</td><td>${p.count}</td></tr>`).join('')}</tbody>
  </table>
  
  <h2>Kundetrakt</h2>
  <table>
    <thead><tr><th>Steg</th><th>Antall</th></tr></thead>
    <tbody>
      <tr><td>Landing</td><td>${funnelStats.landing}</td></tr>
      <tr><td>Produktvisning</td><td>${funnelStats.productView}</td></tr>
      <tr><td>Start bestilling</td><td>${funnelStats.checkoutStart}</td></tr>
      <tr><td>Fullført bestilling</td><td>${funnelStats.checkoutComplete}</td></tr>
    </tbody>
  </table>
  
  <div class="footer">Ditt Produkt™ · betakaroten.plus · Konfidensielt</div>
</body>
</html>`;
}

const GOLD = [212, 175, 55] as const;
const DARK = [28, 28, 28] as const;
const GRAY = [120, 113, 108] as const;

function addPdfHeader(doc: PDFKit.PDFDocument, title: string, subtitle: string) {
  doc.rect(0, 0, doc.page.width, 80).fill(`rgb(${DARK.join(',')})`);
  doc.fillColor(`rgb(${GOLD.join(',')})`)
    .fontSize(22)
    .text('Ditt Produkt', 40, 25, { continued: true })
    .fillColor('white')
    .fontSize(10)
    .text('  MatrixCORE', { baseline: 'middle' });
  doc.fillColor('white').fontSize(14).text(title, 40, 50);
  doc.fillColor(`rgb(${GRAY.join(',')})`)
    .fontSize(9)
    .text(subtitle, doc.page.width - 250, 55, { width: 210, align: 'right' });
  doc.moveDown(2);
  doc.y = 100;
}

function addPdfFooter(doc: PDFKit.PDFDocument) {
  const y = doc.page.height - 30;
  doc.fillColor(`rgb(${GRAY.join(',')})`).fontSize(8)
    .text('Ditt Produkt™ · betakaroten.plus · Konfidensielt', 40, y, { align: 'center', width: doc.page.width - 80 });
}

function addSectionTitle(doc: PDFKit.PDFDocument, title: string) {
  if (doc.y > doc.page.height - 100) doc.addPage();
  doc.moveDown(0.8);
  doc.rect(40, doc.y, doc.page.width - 80, 1).fill(`rgb(${GOLD.join(',')})`);
  doc.moveDown(0.3);
  doc.fillColor(`rgb(${DARK.join(',')})`)
    .fontSize(13)
    .text(title, 40);
  doc.moveDown(0.4);
}

function addKpiRow(doc: PDFKit.PDFDocument, items: { label: string; value: string }[]) {
  const colW = (doc.page.width - 80) / items.length;
  const startY = doc.y;
  items.forEach((item, i) => {
    const x = 40 + i * colW;
    doc.rect(x + 2, startY, colW - 4, 48).fill('#f5f5f0');
    doc.fillColor(`rgb(${GOLD.join(',')})`)
      .fontSize(18)
      .text(item.value, x + 8, startY + 8, { width: colW - 16, align: 'center' });
    doc.fillColor(`rgb(${GRAY.join(',')})`)
      .fontSize(7)
      .text(item.label.toUpperCase(), x + 8, startY + 32, { width: colW - 16, align: 'center' });
  });
  doc.y = startY + 58;
}

function drawTableHeader(doc: PDFKit.PDFDocument, headers: string[], cols: number[], tableWidth: number, rowH: number) {
  let x = 40;
  doc.rect(40, doc.y, tableWidth, rowH).fill(`rgb(${DARK.join(',')})`);
  headers.forEach((h, i) => {
    doc.fillColor(`rgb(${GOLD.join(',')})`)
      .fontSize(8)
      .text(h, x + 4, doc.y + 4, { width: cols[i] - 8 });
    x += cols[i];
  });
  doc.y += rowH;
}

function addTable(doc: PDFKit.PDFDocument, headers: string[], rows: string[][], colWidths?: number[]) {
  const tableWidth = doc.page.width - 80;
  const cols = colWidths || headers.map(() => tableWidth / headers.length);
  const rowH = 18;

  if (doc.y > doc.page.height - 60) doc.addPage();

  drawTableHeader(doc, headers, cols, tableWidth, rowH);

  rows.forEach((row, ri) => {
    if (doc.y > doc.page.height - 50) {
      doc.addPage();
      doc.y = 40;
      drawTableHeader(doc, headers, cols, tableWidth, rowH);
    }
    if (ri % 2 === 0) {
      doc.rect(40, doc.y, tableWidth, rowH).fill('#fafaf5');
    }
    let x = 40;
    row.forEach((cell, ci) => {
      doc.fillColor(`rgb(${DARK.join(',')})`)
        .fontSize(8)
        .text(cell, x + 4, doc.y + 4, { width: cols[ci] - 8 });
      x += cols[ci];
    });
    doc.y += rowH;
  });
  doc.moveDown(0.5);
}

function fmtNok(val: number): string {
  return val.toLocaleString('nb-NO') + ' kr';
}

export async function generateReportPDF(type: string, days: number = 30): Promise<Buffer> {
  const dateStr = new Date().toLocaleDateString('nb-NO', { year: 'numeric', month: 'long', day: 'numeric' });
  const subtitle = `Generert ${dateStr} · Siste ${days} dager`;

  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  if (type === 'dashboard') {
    const overview = await storage.getAnalyticsOverview(days);
    const orderStats = await storage.getOrderStats(days);
    const funnelStats = await storage.getFunnelStats(days);

    addPdfHeader(doc, 'Dashboard-rapport', subtitle);

    addKpiRow(doc, [
      { label: 'Sidevisninger', value: overview.totalPageViews.toLocaleString('nb-NO') },
      { label: 'Unike besøkende', value: overview.uniqueVisitors.toLocaleString('nb-NO') },
      { label: 'Ordrer', value: orderStats.totalOrders.toString() },
      { label: 'Omsetning', value: fmtNok(orderStats.totalRevenue) },
    ]);

    addKpiRow(doc, [
      { label: 'Konverteringsrate', value: `${(overview.conversionRate * 100).toFixed(1)}%` },
      { label: 'Gj.snitt ordre', value: fmtNok(orderStats.averageOrderValue) },
      { label: 'Fullført', value: orderStats.completedOrders.toString() },
      { label: 'Feilet', value: orderStats.failedOrders.toString() },
    ]);

    addSectionTitle(doc, 'Ordrer per status');
    addTable(doc,
      ['Status', 'Antall'],
      orderStats.ordersByStatus.map(s => [s.status, s.count.toString()]),
      [320, 195],
    );

    addSectionTitle(doc, 'Topp trafikkilder');
    addTable(doc,
      ['Kilde', 'Besøk'],
      overview.topSources.slice(0, 10).map(s => [s.source, s.count.toString()]),
      [320, 195],
    );

    addSectionTitle(doc, 'Ordrer per kilde');
    addTable(doc,
      ['Kilde', 'Ordrer', 'Omsetning'],
      orderStats.ordersBySource.map(s => [s.source, s.count.toString(), fmtNok(s.revenue)]),
      [220, 130, 165],
    );

    addSectionTitle(doc, 'Populære sider');
    addTable(doc,
      ['Side', 'Visninger'],
      overview.topPages.slice(0, 10).map(p => [p.url, p.count.toString()]),
      [360, 155],
    );

    addSectionTitle(doc, 'Kundetrakt');
    addTable(doc,
      ['Steg', 'Antall'],
      [
        ['Landing', funnelStats.landing.toString()],
        ['Produktvisning', funnelStats.productView.toString()],
        ['Start bestilling', funnelStats.checkoutStart.toString()],
        ['Fullført bestilling', funnelStats.checkoutComplete.toString()],
      ],
      [320, 195],
    );

    addPdfFooter(doc);
  } else if (type === 'orders') {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    const orders = await storage.getOrders({ startDate });
    const orderStats = await storage.getOrderStats(days);

    addPdfHeader(doc, 'Ordrerapport', subtitle);

    addKpiRow(doc, [
      { label: 'Totalt ordrer', value: orderStats.totalOrders.toString() },
      { label: 'Fullførte', value: orderStats.completedOrders.toString() },
      { label: 'Total omsetning', value: fmtNok(orderStats.totalRevenue) },
      { label: 'Gj.snitt ordre', value: fmtNok(orderStats.averageOrderValue) },
    ]);

    addSectionTitle(doc, 'Ordrer per status');
    addTable(doc,
      ['Status', 'Antall'],
      orderStats.ordersByStatus.map(s => [s.status, s.count.toString()]),
      [320, 195],
    );

    addSectionTitle(doc, 'Ordrer per kilde');
    addTable(doc,
      ['Kilde', 'Ordrer', 'Omsetning'],
      orderStats.ordersBySource.map(s => [s.source, s.count.toString(), fmtNok(s.revenue)]),
      [220, 130, 165],
    );

    addSectionTitle(doc, 'Ordreliste');
    const orderRows = orders.slice(0, 50).map(o => [
      o.createdAt ? new Date(o.createdAt).toISOString().split('T')[0] : '',
      `${o.firstName} ${o.lastName}`,
      o.status || '',
      fmtNok(o.orderValue || 0),
    ]);
    addTable(doc,
      ['Dato', 'Kunde', 'Status', 'Beløp'],
      orderRows,
      [100, 200, 100, 115],
    );
    if (orders.length > 50) {
      doc.fillColor(`rgb(${GRAY.join(',')})`)
        .fontSize(8)
        .text(`... og ${orders.length - 50} flere ordrer`, 40);
    }

    addPdfFooter(doc);
  } else if (type === 'campaigns') {
    const orderStats = await storage.getOrderStats(days);
    const overview = await storage.getAnalyticsOverview(days);

    addPdfHeader(doc, 'Kampanjerapport', subtitle);

    addKpiRow(doc, [
      { label: 'Totalt ordrer', value: orderStats.totalOrders.toString() },
      { label: 'Omsetning', value: fmtNok(orderStats.totalRevenue) },
      { label: 'Konverteringsrate', value: `${(overview.conversionRate * 100).toFixed(1)}%` },
      { label: 'Unike besøkende', value: overview.uniqueVisitors.toLocaleString('nb-NO') },
    ]);

    addSectionTitle(doc, 'Ordrer per kilde');
    addTable(doc,
      ['Kilde', 'Ordrer', 'Omsetning'],
      orderStats.ordersBySource.map(s => [s.source, s.count.toString(), fmtNok(s.revenue)]),
      [220, 130, 165],
    );

    addSectionTitle(doc, 'Trafikkilder');
    addTable(doc,
      ['Kilde', 'Besøk'],
      overview.topSources.slice(0, 15).map(s => [s.source, s.count.toString()]),
      [320, 195],
    );

    addSectionTitle(doc, 'Populære landingssider');
    addTable(doc,
      ['Side', 'Visninger'],
      overview.topPages.slice(0, 15).map(p => [p.url, p.count.toString()]),
      [360, 155],
    );

    addPdfFooter(doc);
  } else {
    throw new Error(`Ukjent rapporttype: ${type}`);
  }

  doc.end();

  return new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}
