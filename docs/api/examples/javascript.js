/**
 * Betakaroten.plus API Client - JavaScript/Node.js
 * 
 * Eksempel på bruk av External API v1
 */

const API_BASE = 'https://betakaroten.plus/api/v1';
const API_KEY = 'btk_your_api_key_here';

class BetakarotenAPI {
  constructor(apiKey, baseUrl = API_BASE) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
  }

  async request(endpoint, options = {}) {
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    return response.json();
  }

  // Analytics
  async getAnalyticsOverview(days = 30) {
    return this.request(`/analytics/overview?days=${days}`);
  }

  async getPageViews(options = {}) {
    const params = new URLSearchParams(options);
    return this.request(`/analytics/pageviews?${params}`);
  }

  async getConversions(options = {}) {
    const params = new URLSearchParams(options);
    return this.request(`/analytics/conversions?${params}`);
  }

  // Orders
  async getOrders(options = {}) {
    const params = new URLSearchParams(options);
    return this.request(`/orders?${params}`);
  }

  async getOrder(id) {
    return this.request(`/orders/${id}`);
  }

  async updateOrderStatus(id, status) {
    return this.request(`/orders/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
  }

  async getOrderStats(days = 30) {
    return this.request(`/orders/stats/overview?days=${days}`);
  }

  // Articles
  async getArticles(options = {}) {
    const params = new URLSearchParams(options);
    return this.request(`/articles?${params}`);
  }

  async getArticle(id) {
    return this.request(`/articles/${id}`);
  }

  async createArticle(data) {
    return this.request('/articles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateArticle(id, data) {
    return this.request(`/articles/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteArticle(id) {
    return this.request(`/articles/${id}`, {
      method: 'DELETE',
    });
  }

  // Categories
  async getCategories() {
    return this.request('/categories');
  }

  async createCategory(data) {
    return this.request('/categories', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // Subscribers
  async getSubscribers(options = {}) {
    const params = new URLSearchParams(options);
    return this.request(`/subscribers?${params}`);
  }

  async createSubscriber(data) {
    return this.request('/subscribers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getSubscriberStats() {
    return this.request('/subscribers/stats/overview');
  }

}

// Eksempel på bruk
async function main() {
  const api = new BetakarotenAPI(API_KEY);

  try {
    // Hent analysesammendrag
    const analytics = await api.getAnalyticsOverview(30);
    console.log('Analytikk:', analytics.data);

    // Hent ordrer
    const orders = await api.getOrders({ limit: 10 });
    console.log('Ordrer:', orders.data);

    // Hent artikler
    const articles = await api.getArticles({ status: 'published', limit: 5 });
    console.log('Artikler:', articles.data);

    // Opprett ny artikkel
    const newArticle = await api.createArticle({
      title: 'Test Artikkel',
      slug: 'test-artikkel',
      content: '<p>Dette er innholdet</p>',
      status: 'draft',
    });
    console.log('Ny artikkel opprettet:', newArticle.data);

  } catch (error) {
    console.error('Feil:', error.message);
  }
}

main();

module.exports = { BetakarotenAPI };
