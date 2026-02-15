import { useEffect, useState, useRef } from 'react';

interface ABVariant {
  id: string;
  name: string;
  content: string;
}

interface ActiveTest {
  id: string;
  element: string;
  variants: ABVariant[];
  trafficSplit: number;
}

export function useABTest(page: string, element: string): { content: string | null; testId: string | null; variant: string | null } {
  const [content, setContent] = useState<string | null>(null);
  const [testId, setTestId] = useState<string | null>(null);
  const [variant, setVariant] = useState<string | null>(null);
  const impressionSent = useRef(false);

  useEffect(() => {
    const visitorId = localStorage.getItem('visitor_id');
    if (!visitorId) return;

    fetch(`/api/ab-test/active?page=${encodeURIComponent(page)}`)
      .then(r => r.ok ? r.json() : [])
      .then((tests: ActiveTest[]) => {
        const test = tests.find(t => t.element === element);
        if (!test || test.variants.length < 2) return;

        const storedKey = `ab_${test.id}`;
        let chosenVariant = localStorage.getItem(storedKey);
        
        if (!chosenVariant) {
          const rand = Math.random() * 100;
          chosenVariant = rand < (test.trafficSplit || 50) ? 'a' : 'b';
          localStorage.setItem(storedKey, chosenVariant);
        }

        const variantData = test.variants.find(v => v.id === chosenVariant);
        if (variantData) {
          setContent(variantData.content);
          setTestId(test.id);
          setVariant(chosenVariant);

          if (!impressionSent.current) {
            impressionSent.current = true;
            fetch('/api/ab-test/impression', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ testId: test.id, visitorId, variant: chosenVariant }),
            }).catch(() => {});
          }
        }
      })
      .catch(() => {});
  }, [page, element]);

  return { content, testId, variant };
}

export function convertABTest(testId: string): void {
  const visitorId = localStorage.getItem('visitor_id');
  if (!visitorId || !testId) return;
  fetch('/api/ab-test/convert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ testId, visitorId }),
  }).catch(() => {});
}
