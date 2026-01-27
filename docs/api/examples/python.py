"""
Betakaroten.plus API Client - Python

Eksempel på bruk av External API v1
"""

import requests
from typing import Optional, Dict, Any
from datetime import datetime

API_BASE = 'https://betakaroten.plus/api/v1'
API_KEY = 'btk_your_api_key_here'


class BetakarotenAPI:
    def __init__(self, api_key: str, base_url: str = API_BASE):
        self.api_key = api_key
        self.base_url = base_url
        self.session = requests.Session()
        self.session.headers.update({
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
        })

    def _request(self, method: str, endpoint: str, **kwargs) -> Dict[str, Any]:
        response = self.session.request(
            method,
            f'{self.base_url}{endpoint}',
            **kwargs
        )
        response.raise_for_status()
        return response.json()

    # Analytics
    def get_analytics_overview(self, days: int = 30) -> Dict[str, Any]:
        return self._request('GET', f'/analytics/overview?days={days}')

    def get_page_views(self, start_date: Optional[str] = None, 
                       end_date: Optional[str] = None,
                       limit: int = 1000) -> Dict[str, Any]:
        params = {'limit': limit}
        if start_date:
            params['startDate'] = start_date
        if end_date:
            params['endDate'] = end_date
        return self._request('GET', '/analytics/pageviews', params=params)

    def get_conversions(self, start_date: Optional[str] = None,
                        end_date: Optional[str] = None) -> Dict[str, Any]:
        params = {}
        if start_date:
            params['startDate'] = start_date
        if end_date:
            params['endDate'] = end_date
        return self._request('GET', '/analytics/conversions', params=params)

    # Orders
    def get_orders(self, limit: int = 100, 
                   start_date: Optional[str] = None) -> Dict[str, Any]:
        params = {'limit': limit}
        if start_date:
            params['startDate'] = start_date
        return self._request('GET', '/orders', params=params)

    def get_order(self, order_id: str) -> Dict[str, Any]:
        return self._request('GET', f'/orders/{order_id}')

    def update_order_status(self, order_id: str, status: str) -> Dict[str, Any]:
        return self._request('PUT', f'/orders/{order_id}/status', json={'status': status})

    def get_order_stats(self, days: int = 30) -> Dict[str, Any]:
        return self._request('GET', f'/orders/stats/overview?days={days}')

    # Articles
    def get_articles(self, status: Optional[str] = None,
                     category_id: Optional[str] = None,
                     limit: int = 100) -> Dict[str, Any]:
        params = {'limit': limit}
        if status:
            params['status'] = status
        if category_id:
            params['categoryId'] = category_id
        return self._request('GET', '/articles', params=params)

    def get_article(self, article_id: str) -> Dict[str, Any]:
        return self._request('GET', f'/articles/{article_id}')

    def create_article(self, data: Dict[str, Any]) -> Dict[str, Any]:
        return self._request('POST', '/articles', json=data)

    def update_article(self, article_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        return self._request('PUT', f'/articles/{article_id}', json=data)

    def delete_article(self, article_id: str) -> Dict[str, Any]:
        return self._request('DELETE', f'/articles/{article_id}')

    # Categories
    def get_categories(self) -> Dict[str, Any]:
        return self._request('GET', '/categories')

    def create_category(self, data: Dict[str, Any]) -> Dict[str, Any]:
        return self._request('POST', '/categories', json=data)

    # Subscribers
    def get_subscribers(self, status: Optional[str] = None,
                        limit: int = 100) -> Dict[str, Any]:
        params = {'limit': limit}
        if status:
            params['status'] = status
        return self._request('GET', '/subscribers', params=params)

    def create_subscriber(self, email: str, name: Optional[str] = None) -> Dict[str, Any]:
        data = {'email': email}
        if name:
            data['name'] = name
        return self._request('POST', '/subscribers', json=data)

    def get_subscriber_stats(self) -> Dict[str, Any]:
        return self._request('GET', '/subscribers/stats/overview')



def main():
    api = BetakarotenAPI(API_KEY)

    try:
        # Hent analysesammendrag
        analytics = api.get_analytics_overview(30)
        print('Analytikk:', analytics['data'])

        # Hent ordrer
        orders = api.get_orders(limit=10)
        print('Ordrer:', orders['data'])

        # Hent artikler
        articles = api.get_articles(status='published', limit=5)
        print('Artikler:', articles['data'])

        # Opprett ny artikkel
        new_article = api.create_article({
            'title': 'Test Artikkel',
            'slug': 'test-artikkel',
            'content': '<p>Dette er innholdet</p>',
            'status': 'draft',
        })
        print('Ny artikkel opprettet:', new_article['data'])

    except requests.exceptions.HTTPError as e:
        print(f'HTTP Feil: {e.response.status_code} - {e.response.text}')
    except Exception as e:
        print(f'Feil: {e}')


if __name__ == '__main__':
    main()
