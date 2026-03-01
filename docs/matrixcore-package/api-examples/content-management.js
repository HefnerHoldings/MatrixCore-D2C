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

async function postJSON(endpoint, body) {
  const res = await fetch(`${API_URL}${endpoint}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function putJSON(endpoint, body) {
  const res = await fetch(`${API_URL}${endpoint}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function contentManagementDemo() {
  console.log('=== Innholdsstyring fra Matrix ===\n');

  // 1. Liste alle redigerbare sider
  console.log('1. Henter alle redigerbare sider...');
  const pages = await fetchJSON('/api/v1/pages');
  console.log(`  ${pages.data?.length || 0} sider tilgjengelig:`);
  pages.data?.forEach(p => console.log(`  - ${p.path}: ${p.title || '(ingen tittel)'}`));

  // 2. Oppdater vilkår-side
  console.log('\n2. Oppdater vilkår-side...');
  const updatedPage = await putJSON('/api/v1/pages/vilkar', {
    title: 'Kjøpsbetingelser',
    content: `<h1>Kjøpsbetingelser for Betakaroten.plus</h1>
<p>Sist oppdatert: ${new Date().toLocaleDateString('no-NO')}</p>
<h2>1. Generelt</h2>
<p>Disse vilkårene gjelder for kjøp av produkter fra Betakaroten.plus, drevet av VitaPura AS.</p>
<h2>2. Priser</h2>
<p>Alle priser er oppgitt i NOK inkludert mva. Introduksjonspris gjelder første leveranse.</p>
<h2>3. Levering</h2>
<p>Levering skjer normalt innen 3-5 virkedager etter bestilling.</p>
<h2>4. Angrerett</h2>
<p>Du har 14 dagers angrerett fra mottak av varen.</p>`,
    metaTitle: 'Kjøpsbetingelser | Betakaroten.plus',
    metaDescription: 'Les våre kjøpsbetingelser for abonnement på Royal Tan.'
  });
  console.log('  Oppdatert:', updatedPage.success);

  // 3. Opprett ny artikkel
  console.log('\n3. Oppretter ny artikkel...');
  try {
    const article = await postJSON('/api/v1/articles', {
      title: 'Betakaroten: Alt du trenger å vite i 2026',
      slug: 'betakaroten-guide-2026',
      content: `<h1>Betakaroten: Komplett guide for 2026</h1>
<p>Betakaroten er et naturlig pigment som finnes i gulrøtter, søtpoteter og andre oransje grønnsaker.</p>
<h2>Hva er betakaroten?</h2>
<p>Betakaroten er et provitamin A-karotenoid som kroppen konverterer til vitamin A etter behov.</p>
<h2>Fordeler</h2>
<ul>
<li>Naturlig solbeskyttelse innenfra</li>
<li>Antioksidant som beskytter celler</li>
<li>Støtter immunforsvaret</li>
<li>Gir en naturlig gylden glød</li>
</ul>`,
      excerpt: 'Komplett guide til betakaroten — fordeler, dosering og forskning.',
      status: 'published',
      metaTitle: 'Betakaroten Guide 2026 | Alt du trenger å vite',
      metaDescription: 'Lær alt om betakaroten — naturlig solbeskyttelse, antioksidant og gylden glød.'
    });
    console.log(`  Artikkel opprettet: ${article.data?.id}`);
  } catch (e) {
    console.log(`  (Kan feile ved duplikat slug): ${e.message}`);
  }

  // 4. Oppdater eksisterende artikkel
  console.log('\n4. Henter artikler for oppdatering...');
  const articles = await fetchJSON('/api/v1/articles?status=published');
  if (articles.data?.length > 0) {
    const first = articles.data[0];
    console.log(`  Oppdaterer: "${first.title}"`);
    await putJSON(`/api/v1/articles/${first.id}`, {
      metaDescription: `${first.metaDescription || first.excerpt || ''} — Oppdatert ${new Date().toLocaleDateString('no-NO')}`
    });
    console.log('  Oppdatert!');
  }

  // 5. Trigger AI-artikkelgenerering
  console.log('\n5. Trigger AI-artikkelgenerering...');
  try {
    const generated = await postJSON('/api/v1/control/ai/generate-article', {
      topic: 'Betakaroten og hud om vinteren',
      targetKeyword: 'betakaroten vinterhud',
      categoryId: null
    });
    console.log(`  Generering startet: ${generated.data?.articleId || 'i kø'}`);
  } catch (e) {
    console.log(`  ${e.message}`);
  }

  // 6. Generer innholdsplan
  console.log('\n6. Trigger innholdsplan-generering...');
  try {
    const plan = await postJSON('/api/v1/control/content-plan/generate', {
      weeks: 4,
      articlesPerWeek: 2
    });
    console.log(`  Plan generert: ${plan.data?.items?.length || 0} artikler planlagt`);
  } catch (e) {
    console.log(`  ${e.message}`);
  }

  // 7. Oppdater SEO
  console.log('\n7. Oppdater side-SEO...');
  try {
    const seo = await putJSON('/api/v1/page-seo/bestill', {
      title: 'Bestill Royal Tan',
      metaTitle: 'Bestill Royal Tan — Naturlig gylden glød | Betakaroten.plus',
      metaDescription: 'Bestill Royal Tan med betakaroten. Introduksjonspris 179 kr. Fri frakt fra andre levering.'
    });
    console.log('  SEO oppdatert');
  } catch (e) {
    console.log(`  ${e.message}`);
  }

  console.log('\n=== Ferdig ===');
}

contentManagementDemo().catch(console.error);
