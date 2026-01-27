/**
 * Betakaroten.plus Webhook Handler - Node.js/Express
 * 
 * Eksempel på mottak og verifisering av webhooks
 */

const express = require('express');
const crypto = require('crypto');

const app = express();
const WEBHOOK_SECRET = 'your_webhook_secret_here';

// Middleware for å hente raw body for signaturverifisering
app.use('/webhook', express.raw({ type: 'application/json' }));

/**
 * Verifiser webhook-signatur
 */
function verifySignature(payload, signature) {
  if (!signature || !signature.startsWith('sha256=')) {
    return false;
  }
  
  const expectedSignature = 'sha256=' + 
    crypto.createHmac('sha256', WEBHOOK_SECRET)
      .update(payload)
      .digest('hex');
  
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );
  } catch {
    return false;
  }
}

/**
 * Webhook endpoint
 */
app.post('/webhook', (req, res) => {
  const signature = req.headers['x-webhook-signature'];
  const event = req.headers['x-webhook-event'];
  const timestamp = req.headers['x-webhook-timestamp'];
  
  // Verifiser signatur
  if (!verifySignature(req.body, signature)) {
    console.error('Ugyldig webhook-signatur');
    return res.status(401).json({ error: 'Invalid signature' });
  }
  
  // Parse payload
  let payload;
  try {
    payload = JSON.parse(req.body.toString());
  } catch (e) {
    console.error('Kunne ikke parse webhook payload');
    return res.status(400).json({ error: 'Invalid JSON' });
  }
  
  console.log(`Mottok webhook: ${event} @ ${timestamp}`);
  console.log('Data:', JSON.stringify(payload.data, null, 2));
  
  // Håndter ulike hendelser
  switch (payload.event) {
    case 'order.created':
      handleNewOrder(payload.data);
      break;
      
    case 'order.updated':
      handleOrderUpdate(payload.data);
      break;
      
    case 'order.completed':
      handleOrderCompleted(payload.data);
      break;
      
    case 'article.published':
      handleArticlePublished(payload.data);
      break;
      
    case 'subscriber.created':
      handleNewSubscriber(payload.data);
      break;
      
    default:
      console.log(`Ukjent hendelse: ${payload.event}`);
  }
  
  // Bekreft mottak
  res.status(200).json({ received: true });
});

// Hendelseshåndterere
function handleNewOrder(data) {
  console.log('Ny ordre mottatt:', data.id);
  // Send bekreftelsese-post
  // Oppdater CRM
  // Varsle kundeservice
}

function handleOrderUpdate(data) {
  console.log('Ordre oppdatert:', data.id, '->', data.status);
  // Synkroniser med eksternt system
}

function handleOrderCompleted(data) {
  console.log('Ordre fullført:', data.id);
  // Utløs leveranseprosess
  // Oppdater regnskap
}

function handleArticlePublished(data) {
  console.log('Artikkel publisert:', data.title);
  // Publiser til sosiale medier
  // Send nyhetsbrev
  // Oppdater sitemap
}

function handleNewSubscriber(data) {
  console.log('Ny abonnent:', data.email);
  // Legg til i e-postliste
  // Send velkomstmelding
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Webhook server kjører på port ${PORT}`);
});
