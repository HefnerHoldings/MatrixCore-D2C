const ENDPOINTS = [
  '/',
  '/admin'
];

async function runTests() {
  console.log('Starting frontend UI fetch tests...');
  let passed = 0;
  
  for (const endpoint of ENDPOINTS) {
    try {
      const response = await fetch(`http://localhost:5000${endpoint}`);
      const text = await response.text();
      
      if (response.ok && text.includes('<html')) {
        console.log(`[PASS] ${endpoint} - Status: ${response.status} - Valid HTML returned`);
        passed++;
      } else {
        console.log(`[FAIL] ${endpoint} - Status: ${response.status} - Content start: ${text.substring(0, 100)}`);
      }
    } catch (err) {
      console.log(`[FAIL] ${endpoint} - Error: ${err.message}`);
    }
  }
  
  console.log(`\nTests completed: ${passed}/${ENDPOINTS.length} passed.`);
}

runTests();
