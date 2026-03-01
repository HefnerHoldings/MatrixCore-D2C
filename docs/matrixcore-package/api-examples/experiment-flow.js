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

async function fullExperimentLifecycle() {
  console.log('=== Komplett eksperiment-livssyklus ===\n');

  // Steg 1: Sjekk ventende AI-forslag
  console.log('STEG 1: Sjekk AI-forslag');
  const proposals = await fetchJSON('/api/v1/marketing/ai-proposals?status=proposed');
  console.log(`  ${proposals.data?.length || 0} ventende forslag\n`);

  if (proposals.data?.length > 0) {
    const proposal = proposals.data[0];
    console.log(`  Forslag: "${proposal.title}"`);
    console.log(`  Type: ${proposal.proposalType}`);
    console.log(`  Prioritet: ${proposal.priority}`);
    console.log(`  Begrunnelse: ${proposal.rationale?.substring(0, 150)}...\n`);

    // Steg 2: Godkjenn forslaget
    console.log('STEG 2: Godkjenn forslag');
    const reviewed = await putJSON(`/api/v1/marketing/ai-proposals/${proposal.id}/review`, {
      status: 'approved',
      feedback: 'Godkjent — start med lavt budsjett',
      reviewedBy: 'matrix-admin'
    });
    console.log(`  Status: ${reviewed.data?.status}\n`);

    // Steg 3: Konverter til eksperiment
    console.log('STEG 3: Konverter til eksperiment');
    const implemented = await postJSON(`/api/v1/marketing/ai-proposals/${proposal.id}/implement`, {
      approvedBy: 'matrix-admin'
    });
    const experimentId = implemented.data?.experimentId;
    console.log(`  Eksperiment opprettet: ID ${experimentId}\n`);

    // Steg 4: Aktiver eksperimentet
    console.log('STEG 4: Aktiver eksperiment');
    const activated = await postJSON(`/api/v1/marketing/experiments/${experimentId}/activate`, {
      approvedBy: 'matrix-admin'
    });
    console.log(`  Status: ${activated.data?.status}`);
    console.log(`  StartDate: ${activated.data?.startDate}\n`);

    // Steg 5: Hent UTM-lenker
    console.log('STEG 5: Hent UTM-lenker');
    const experiment = await fetchJSON(`/api/v1/marketing/experiments/${experimentId}`);
    console.log(`  UTM-kampanje: ${experiment.data?.utmCampaign}`);
    console.log(`  Landingssider: ${experiment.data?.landingPages?.join(', ')}`);
    console.log(`  Plattformer: ${experiment.data?.platforms?.join(', ')}\n`);

    // Steg 6: Importer daglig data (normalt via ad-spend + webhook)
    console.log('STEG 6: Importer daglig resultat');
    const resultAdded = await postJSON(`/api/admin/experiments/${experimentId}/results`, {
      date: new Date().toISOString().split('T')[0],
      landingPage: experiment.data?.landingPages?.[0] || '/lp/solklar',
      adType: 'video',
      platform: 'meta',
      visits: 450,
      conversions: 12,
      spend: 500,
      revenue: 2148
    });
    console.log(`  Resultat registrert\n`);

    // Steg 7: Avslutt eksperiment (etter nok data)
    console.log('STEG 7: Avslutt eksperiment');
    const completed = await postJSON(`/api/v1/marketing/experiments/${experimentId}/complete`, {});
    console.log(`  Status: ${completed.data?.status}`);
    console.log(`  Innsikter generert: ${completed.data?.insights?.length || 0}\n`);

    // Steg 8: Les innsikter
    console.log('STEG 8: Les innsikter');
    const details = await fetchJSON(`/api/v1/marketing/experiments/${experimentId}`);
    if (details.data?.insights) {
      details.data.insights.forEach(i => {
        console.log(`  [${i.insightType}] ${i.title} (${Math.round(i.confidence * 100)}% konfidens)`);
      });
    }
  } else {
    // Alternativ: Opprett eksperiment manuelt
    console.log('  Ingen forslag — oppretter eksperiment manuelt\n');

    console.log('STEG 2: Opprett eksperiment');
    const created = await postJSON('/api/admin/experiments', {
      name: 'Solklar vs Standard LP',
      description: 'Teste om /lp/solklar konverterer bedre enn / for Meta-trafikk',
      productSlug: 'royal-tan',
      platforms: ['meta'],
      landingPages: ['/', '/lp/solklar'],
      adTypes: ['image', 'video'],
      weeklyBudget: 1000,
      totalBudget: 4000,
      plannedDurationWeeks: 4,
      goalDescription: 'Finne beste LP for Meta',
      goalMetric: 'conversion_rate',
      goalTarget: 3.0,
      createdBy: 'human'
    });
    console.log(`  Opprettet: ${created.data?.id}`);
    console.log(`  UTM: ${created.data?.utmCampaign}\n`);

    console.log('STEG 3: Aktiver eksperiment');
    const activated = await postJSON(`/api/v1/marketing/experiments/${created.data?.id}/activate`, {
      approvedBy: 'matrix-admin'
    });
    console.log(`  Status: ${activated.data?.status}`);
  }

  console.log('\n=== Livssyklus demonstrert ===');
}

fullExperimentLifecycle().catch(console.error);
