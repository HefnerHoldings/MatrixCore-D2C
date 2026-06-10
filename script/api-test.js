const ENDPOINTS = [
  '/api/health',
  '/api/products',
  '/api/brands',
  '/api/organizations',
  '/api/helpdesk/threads',
  '/api/admin/products'
];

async function runTests() {
  console.log('Starting backend API tests...');
  let passed = 0;
  
  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(`http://localhost:5000${endpoint}`);
      const text = await response.text();
      
      if (response.ok) {
        console.log(`[PASS] ${endpoint} - Status: ${response.status}`);
        passed++;
      } else {
        console.log(`[FAIL] ${endpoint} - Status: ${response.status} - Response: ${text.substring(0, 100)}`);
      }
    } catch (err) {
      console.log(`[FAIL] ${endpoint} - Error: ${err.message}`);
    }
  }
  
  console.log(`\nTests completed: ${passed}/${ENDPOINTS.length} passed.`);
}

runTests();
