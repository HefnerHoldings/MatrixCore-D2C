import { useState, useEffect, useRef, useCallback } from "react";

interface VisitorScore {
  conversionProbability: number;
  clusterName: string | null;
  recommendedAction: string;
}

export function useVisitorScore() {
  const [score, setScore] = useState<VisitorScore | null>(null);
  const [loading, setLoading] = useState(false);
  const hasFetched = useRef(false);
  const visitorId = useRef<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem("rt_visitor_id");
    if (stored) {
      visitorId.current = stored;
    }
  }, []);

  const fetchScore = useCallback(async () => {
    if (!visitorId.current || hasFetched.current) return;

    try {
      setLoading(true);
      const res = await fetch("/api/visitor/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitorId: visitorId.current }),
      });

      if (res.ok) {
        const data = await res.json();
        setScore(data);
        hasFetched.current = true;
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchScore();
    }, 30000);

    return () => clearTimeout(timer);
  }, [fetchScore]);

  const refreshScore = useCallback(() => {
    hasFetched.current = false;
    fetchScore();
  }, [fetchScore]);

  return {
    conversionProbability: score?.conversionProbability ?? null,
    clusterName: score?.clusterName ?? null,
    recommendedAction: score?.recommendedAction ?? "nothing",
    loading,
    refreshScore,
  };
}
