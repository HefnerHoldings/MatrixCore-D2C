import { storage } from './storage';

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
    ((o.orderValue || 0) / 100).toFixed(2),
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
  csv += `Total omsetning (NOK),${(orderStats.totalRevenue / 100).toFixed(2)}\n`;
  csv += `Gjennomsnittlig ordreverdi (NOK),${(orderStats.averageOrderValue / 100).toFixed(2)}\n`;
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
    csv += `"${s.source}",${s.count},${(s.revenue / 100).toFixed(2)}\n`;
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
  <title>Royal Tan Dashboard-rapport - ${dateStr}</title>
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
  <h1>Royal Tan™ Dashboard</h1>
  <div class="subtitle">Rapport generert ${dateStr} · Siste ${days} dager</div>
  
  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-value">${overview.totalPageViews.toLocaleString('nb-NO')}</div><div class="kpi-label">Sidevisninger</div></div>
    <div class="kpi"><div class="kpi-value">${overview.uniqueVisitors.toLocaleString('nb-NO')}</div><div class="kpi-label">Unike besøkende</div></div>
    <div class="kpi"><div class="kpi-value">${orderStats.totalOrders}</div><div class="kpi-label">Ordrer</div></div>
    <div class="kpi"><div class="kpi-value">${(orderStats.totalRevenue / 100).toLocaleString('nb-NO', { minimumFractionDigits: 0 })} kr</div><div class="kpi-label">Omsetning</div></div>
  </div>
  
  <h2>Konvertering</h2>
  <div class="kpi-grid">
    <div class="kpi"><div class="kpi-value">${(overview.conversionRate * 100).toFixed(1)}%</div><div class="kpi-label">Konverteringsrate</div></div>
    <div class="kpi"><div class="kpi-value">${(orderStats.averageOrderValue / 100).toFixed(0)} kr</div><div class="kpi-label">Gj.snitt ordre</div></div>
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
    <tbody>${orderStats.ordersBySource.map(s => `<tr><td>${s.source}</td><td>${s.count}</td><td>${(s.revenue / 100).toFixed(0)} kr</td></tr>`).join('')}</tbody>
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
  
  <div class="footer">Royal Tan™ · betakaroten.plus · Konfidensielt</div>
</body>
</html>`;
}
