const crypto = require('crypto');
const http = require('http');

const WEBHOOK_SECRET = process.env.BETAKAROTEN_WEBHOOK_SECRET;
const PORT = process.env.WEBHOOK_PORT || 3001;

function verifySignature(payload, signature) {
  if (!WEBHOOK_SECRET || !signature) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch {
    return false;
  }
}

const eventHandlers = {
  'order.created': (data) => {
    console.log(`[ORDRE] Ny ordre: ${data.id} — ${data.orderValue} NOK`);
    console.log(`  Kunde: ${data.firstName} ${data.lastName}`);
    console.log(`  UTM: ${data.utmSource}/${data.utmMedium}/${data.utmCampaign}`);
  },

  'order.completed': (data) => {
    console.log(`[ORDRE] Fullført: ${data.id}`);
  },

  'conversion.tracked': (data) => {
    console.log(`[KONVERTERING] ${data.value} NOK via ${data.utmSource} — LP: ${data.landingPage}`);
  },

  'session.completed': (data) => {
    console.log(`[SESSION] ${data.visitorId} — ${data.pagesVisited?.length || 0} sider, ${data.duration}s`);
  },

  'ml.prediction_updated': (data) => {
    console.log(`[ML] Besøker ${data.visitorId} — kluster: ${data.cluster}, P(konv): ${data.conversionProbability}`);
  },

  'experiment.result_added': (data) => {
    console.log(`[EKSPERIMENT] Dag-data for exp ${data.experimentId}: ${data.conversions} konv, ${data.spend} NOK`);
  },

  'experiment.completed': (data) => {
    console.log(`[EKSPERIMENT] Avsluttet: ${data.name}`);
    if (data.insights) {
      data.insights.forEach(i => console.log(`  Innsikt: [${i.insightType}] ${i.title}`));
    }
  },

  'ai.proposal_created': (data) => {
    console.log(`[AI] Nytt forslag: [${data.priority}] ${data.title}`);
    console.log(`  Type: ${data.proposalType}`);
    console.log(`  Begrunnelse: ${data.rationale?.substring(0, 100)}...`);
  },

  'ai.knowledge_updated': (data) => {
    console.log(`[KB] Oppdatert: [${data.category}] ${data.title}`);
  },

  'fraud.alert': (data) => {
    console.log(`[FRAUD] ⚠️ Ordre ${data.orderId} — score: ${data.fraudScore}`);
    console.log(`  Flagg: ${data.fraudFlags}`);
  },

  'cart.abandoned': (data) => {
    console.log(`[CART] Forlatt: ${data.email || data.phone || data.visitorId}`);
  },

  'review.submitted': (data) => {
    console.log(`[ANMELDELSE] ${data.name}: ${data.rating}/5 — "${data.title}"`);
  },

  'marketing.performance_updated': (data) => {
    console.log(`[KPI] Daglig: ${data.conversions} konv, ${data.revenue} NOK, CPA: ${data.cpa}`);
  },

  'content_plan.generated': (data) => {
    console.log(`[INNHOLD] Ny plan generert — ${data.items?.length || 0} artikler`);
  },

  'seo.analysis_completed': (data) => {
    console.log(`[SEO] Analyse ferdig for artikkel ${data.articleId}`);
  },

  'audience.sync_completed': (data) => {
    console.log(`[AUDIENCE] Sync ferdig: ${data.platform} — ${data.matchedUsers} brukere`);
  }
};

const server = http.createServer((req, res) => {
  if (req.method !== 'POST') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    const signature = req.headers['x-webhook-signature'];
    if (WEBHOOK_SECRET && !verifySignature(body, signature)) {
      console.error('[WEBHOOK] Ugyldig signatur — avvist');
      res.writeHead(401);
      res.end('Invalid signature');
      return;
    }

    try {
      const payload = JSON.parse(body);
      const { event, timestamp, data } = payload;

      console.log(`\n[${new Date(timestamp).toLocaleString('no-NO')}] Event: ${event}`);

      const handler = eventHandlers[event];
      if (handler) {
        handler(data);
      } else {
        console.log(`  Ukjent event: ${event}`, JSON.stringify(data).substring(0, 200));
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ received: true }));
    } catch (err) {
      console.error('[WEBHOOK] Parse-feil:', err.message);
      res.writeHead(400);
      res.end('Bad Request');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Webhook-mottaker kjører på port ${PORT}`);
  console.log(`Registrer URL: https://din-matrix-server.com:${PORT}/`);
  console.log('Events som håndteres:', Object.keys(eventHandlers).join(', '));
});
