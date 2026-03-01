const API_URL = process.env.BETAKAROTEN_API_URL || 'https://betakaroten.plus';
const API_KEY = process.env.BETAKAROTEN_API_KEY;

const headers = {
  'Authorization': `Bearer ${API_KEY}`,
  'Content-Type': 'application/json'
};

async function fetchJSON(endpoint) {
  const res = await fetch(`${API_URL}${endpoint}`, { headers });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function putJSON(endpoint, body) {
  const res = await fetch(`${API_URL}${endpoint}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function pricingManagementDemo() {
  console.log('=== Prisstyring fra Matrix ===\n');

  // 1. Hent gjeldende produktøkonomi
  console.log('1. Gjeldende produktøkonomi:');
  const economics = await fetchJSON('/api/v1/data/product-economics');
  economics.data?.forEach(p => {
    console.log(`\n  ${p.productName} (${p.productSlug}):`);
    console.log(`    Intro: ${p.introPrice} kr (frakt: ${p.shippingCostIntro} kr)`);
    console.log(`    Månedlig: ${p.monthlyPrice} kr (frakt: ${p.shippingCostRecurring} kr)`);
    console.log(`    COGS: ${p.cogsPerUnit} kr, plattformgebyr: ${p.platformFeePercent}%`);
    console.log(`    Forventet retensjon: ${p.expectedRetentionMonths} mnd`);
    console.log(`    ---`);
    console.log(`    LTV 6m: ${p.ltv6m} kr`);
    console.log(`    LTV 12m: ${p.ltv12m} kr`);
    console.log(`    Break-even CPA: ${p.breakEvenCpa} kr`);
    console.log(`    Target CPA (80%): ${p.targetCpa} kr`);
  });

  // 2. Oppdater priser
  console.log('\n\n2. Oppdater priser (f.eks. fjern introfrakt):');
  try {
    const updated = await putJSON('/api/v1/control/pricing', {
      productSlug: 'royal-tan',
      introPrice: 179,
      monthlyPrice: 299,
      shippingCostIntro: 0,
      shippingCostRecurring: 0
    });
    console.log('  Priser oppdatert:', updated.success);
  } catch (e) {
    console.log(`  ${e.message}`);
  }

  // 3. Oppdater produktøkonomi-parametere
  console.log('\n3. Oppdater produktøkonomi:');
  try {
    const updatedEcon = await putJSON('/api/v1/control/product-economics/royal-tan', {
      cogsPerUnit: 42,
      platformFeePercent: 3.0,
      expectedRetentionMonths: 6,
      notes: 'Oppdatert COGS etter ny leverandøravtale Q1 2026'
    });
    console.log('  Økonomi oppdatert:', updatedEcon.success);
  } catch (e) {
    console.log(`  ${e.message}`);
  }

  // 4. Verifiser nye beregninger
  console.log('\n4. Verifiser nye beregninger:');
  const newEconomics = await fetchJSON('/api/v1/data/product-economics');
  newEconomics.data?.forEach(p => {
    console.log(`  ${p.productName}:`);
    console.log(`    LTV 6m: ${p.ltv6m} kr`);
    console.log(`    LTV 12m: ${p.ltv12m} kr`);
    console.log(`    Break-even CPA: ${p.breakEvenCpa} kr`);
    console.log(`    Target CPA: ${p.targetCpa} kr`);
  });

  // 5. Prisscenarier
  console.log('\n\n=== Prisscenarier (kun beregning) ===');
  const scenarios = [
    { name: 'Nåværende', intro: 179, monthly: 299, shipping: 49, retention: 5 },
    { name: 'Fri frakt', intro: 179, monthly: 299, shipping: 0, retention: 5 },
    { name: 'Høyere intro', intro: 229, monthly: 299, shipping: 0, retention: 5 },
    { name: 'Lavere intro + høyere mnd', intro: 149, monthly: 349, shipping: 0, retention: 5 },
    { name: 'Bedre retensjon', intro: 179, monthly: 299, shipping: 0, retention: 7 },
  ];

  const cogs = 45;
  const platformPct = 3.5;

  scenarios.forEach(s => {
    const introRev = s.intro + s.shipping;
    const monthlyRev = s.monthly;
    const introCost = cogs + (s.intro * platformPct / 100);
    const monthlyCost = cogs + (s.monthly * platformPct / 100);
    const introProfit = introRev - introCost;
    const monthlyProfit = monthlyRev - monthlyCost;
    const ltv6m = introProfit + monthlyProfit * Math.min(5, s.retention - 1);
    const ltv12m = introProfit + monthlyProfit * Math.min(11, s.retention - 1);
    const breakEven = Math.round(introProfit);
    const targetCpa = Math.round(breakEven * 0.8);

    console.log(`\n  ${s.name}: intro ${s.intro}kr + frakt ${s.shipping}kr, mnd ${s.monthly}kr, ret ${s.retention}mnd`);
    console.log(`    LTV 6m: ${Math.round(ltv6m)} kr, LTV 12m: ${Math.round(ltv12m)} kr`);
    console.log(`    Break-even CPA: ${breakEven} kr, Target CPA: ${targetCpa} kr`);
  });

  console.log('\n\n=== Ferdig ===');
}

pricingManagementDemo().catch(console.error);
