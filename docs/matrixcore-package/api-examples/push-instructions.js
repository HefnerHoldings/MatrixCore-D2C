const API_URL = process.env.BETAKAROTEN_API_URL || 'https://betakaroten.plus';
const API_KEY = process.env.BETAKAROTEN_API_KEY;

const headers = {
  'Authorization': `Bearer ${API_KEY}`,
  'Content-Type': 'application/json'
};

async function postJSON(endpoint, body) {
  const res = await fetch(`${API_URL}${endpoint}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function putJSON(endpoint, body) {
  const res = await fetch(`${API_URL}${endpoint}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

async function reviewProposal(proposalId, status, feedback) {
  return putJSON(`/api/v1/marketing/ai-proposals/${proposalId}/review`, {
    status,
    feedback,
    reviewedBy: 'matrix-admin'
  });
}

async function implementProposal(proposalId) {
  return postJSON(`/api/v1/marketing/ai-proposals/${proposalId}/implement`, {
    approvedBy: 'matrix-admin'
  });
}

async function activateExperiment(experimentId) {
  return postJSON(`/api/v1/marketing/experiments/${experimentId}/activate`, {
    approvedBy: 'matrix-admin'
  });
}

async function completeExperiment(experimentId) {
  return postJSON(`/api/v1/marketing/experiments/${experimentId}/complete`, {});
}

async function updatePricing(productSlug, prices) {
  return putJSON('/api/v1/control/pricing', {
    productSlug,
    ...prices
  });
}

async function updatePipelineSettings(settings) {
  return putJSON('/api/v1/control/pipeline-settings', settings);
}

async function createAbTest(config) {
  return postJSON('/api/v1/control/ab-test', config);
}

async function triggerAudienceSync(segmentId) {
  return postJSON(`/api/v1/control/audience-sync/${segmentId}`, {});
}

async function sendGeneralInstruction(action, payload) {
  return postJSON('/api/v1/matrix/instructions', { action, payload });
}

async function addKnowledge(entry) {
  return postJSON('/api/v1/marketing/knowledge-base', entry);
}

async function importAdSpend(records) {
  return postJSON('/api/v1/marketing/ad-spend', records);
}

async function demo() {
  console.log('=== Matrix → betakaroten.plus instruksjoner ===\n');

  console.log('1. Godkjenn AI-forslag #1...');
  try {
    const reviewed = await reviewProposal(1, 'approved', 'Godkjent fra Matrix');
    console.log('   Resultat:', reviewed);
  } catch (e) { console.log('   (Demo - forslag finnes kanskje ikke ennå)'); }

  console.log('\n2. Oppdater priser...');
  try {
    const pricing = await updatePricing('royal-tan', {
      introPrice: 199,
      monthlyPrice: 299,
      shippingCostIntro: 0,
      shippingCostRecurring: 0
    });
    console.log('   Resultat:', pricing);
  } catch (e) { console.log('   (Demo):', e.message); }

  console.log('\n3. Legg til kunnskap...');
  try {
    const kb = await addKnowledge({
      category: 'internal_learning',
      title: 'Video outperformer statisk',
      content: 'Video-ads har 40% høyere CR basert på manuell testing Q1 2026',
      source: 'manual',
      tags: ['video', 'creative'],
      confidence: 0.8
    });
    console.log('   Resultat:', kb);
  } catch (e) { console.log('   (Demo):', e.message); }

  console.log('\n4. Importer annonseforbruk...');
  try {
    const spend = await importAdSpend([
      {
        platform: 'meta',
        campaignId: 'camp_001',
        campaignName: 'Royal Tan Sommer 2026',
        date: '2026-03-01',
        spend: 500,
        impressions: 12000,
        clicks: 340,
        conversions: 12
      }
    ]);
    console.log('   Resultat:', spend);
  } catch (e) { console.log('   (Demo):', e.message); }

  console.log('\n=== Ferdig ===');
}

demo().catch(console.error);

module.exports = {
  reviewProposal,
  implementProposal,
  activateExperiment,
  completeExperiment,
  updatePricing,
  updatePipelineSettings,
  createAbTest,
  triggerAudienceSync,
  sendGeneralInstruction,
  addKnowledge,
  importAdSpend
};
