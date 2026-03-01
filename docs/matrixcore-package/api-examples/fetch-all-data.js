const API_URL = process.env.BETAKAROTEN_API_URL || 'https://betakaroten.plus';
const API_KEY = process.env.BETAKAROTEN_API_KEY;

const headers = {
  'Authorization': `Bearer ${API_KEY}`,
  'Content-Type': 'application/json'
};

async function fetchJSON(endpoint, params = {}) {
  const url = new URL(`${API_URL}${endpoint}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url.toString(), { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${endpoint}`);
  return res.json();
}

async function fetchAllData() {
  console.log('=== Henter all data fra betakaroten.plus ===\n');

  const performance = await fetchJSON('/api/v1/marketing/performance', { days: '30' });
  console.log('Marketing KPIer:', JSON.stringify(performance.data?.kpis, null, 2));

  const experiments = await fetchJSON('/api/v1/marketing/experiments');
  console.log(`\nEksperimenter: ${experiments.data?.length || 0} totalt`);

  const proposals = await fetchJSON('/api/v1/marketing/ai-proposals');
  console.log(`AI-forslag: ${proposals.data?.length || 0} totalt`);

  const kb = await fetchJSON('/api/v1/marketing/knowledge-base');
  console.log(`Kunnskapsbase: ${kb.data?.length || 0} oppføringer`);

  const customers = await fetchJSON('/api/v1/data/customers', { limit: '500' });
  console.log(`Kunder: ${customers.data?.length || 0}`);

  const orders = await fetchJSON('/api/v1/orders', { limit: '500' });
  console.log(`Ordrer: ${orders.data?.length || 0}`);

  const sessions = await fetchJSON('/api/v1/data/sessions', { limit: '500' });
  console.log(`Sessions: ${sessions.data?.length || 0}`);

  const mlPredictions = await fetchJSON('/api/v1/data/ml-predictions');
  console.log(`ML-klustere: ${mlPredictions.data?.clusters?.length || 0}`);

  const ads = await fetchJSON('/api/v1/data/ads', { days: '30' });
  console.log(`Annonsedata: ${ads.data?.length || 0} kampanjer`);

  const reviews = await fetchJSON('/api/v1/data/reviews', { limit: '100' });
  console.log(`Anmeldelser: ${reviews.data?.length || 0}`);

  const abandonedCarts = await fetchJSON('/api/v1/data/abandoned-carts', { limit: '100' });
  console.log(`Forlatte handlekurver: ${abandonedCarts.data?.length || 0}`);

  const abTests = await fetchJSON('/api/v1/data/ab-tests');
  console.log(`A/B-tester: ${abTests.data?.length || 0}`);

  const contentPlans = await fetchJSON('/api/v1/data/content-plans');
  console.log(`Innholdsplaner: ${contentPlans.data?.length || 0}`);

  const fraudProfiles = await fetchJSON('/api/v1/data/fraud-profiles', { active: 'true' });
  console.log(`Fraud-profiler: ${fraudProfiles.data?.length || 0}`);

  const productEconomics = await fetchJSON('/api/v1/data/product-economics');
  console.log(`Produktøkonomi: ${productEconomics.data?.length || 0}`);

  const articles = await fetchJSON('/api/v1/articles');
  console.log(`Artikler: ${articles.data?.length || 0}`);

  const pages = await fetchJSON('/api/v1/pages');
  console.log(`Redigerbare sider: ${pages.data?.length || 0}`);

  const subscribers = await fetchJSON('/api/v1/subscribers');
  console.log(`Nyhetsbrev-abonnenter: ${subscribers.data?.length || 0}`);

  console.log('\n=== Ferdig ===');

  return {
    performance: performance.data,
    experiments: experiments.data,
    proposals: proposals.data,
    knowledgeBase: kb.data,
    customers: customers.data,
    orders: orders.data,
    sessions: sessions.data,
    mlPredictions: mlPredictions.data,
    ads: ads.data,
    reviews: reviews.data,
    abandonedCarts: abandonedCarts.data,
    abTests: abTests.data,
    contentPlans: contentPlans.data,
    fraudProfiles: fraudProfiles.data,
    productEconomics: productEconomics.data,
    articles: articles.data,
    pages: pages.data,
    subscribers: subscribers.data
  };
}

fetchAllData().catch(console.error);
