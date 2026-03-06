import { createContext, useContext, type ReactNode } from "react";
import { useVisitorScore } from "@/hooks/useVisitorScore";

interface VisitorScoreContextValue {
  conversionProbability: number | null;
  clusterName: string | null;
  recommendedAction: string;
  loading: boolean;
  refreshScore: () => void;
}

const VisitorScoreContext = createContext<VisitorScoreContextValue>({
  conversionProbability: null,
  clusterName: null,
  recommendedAction: "nothing",
  loading: false,
  refreshScore: () => {},
});

export function VisitorScoreProvider({ children }: { children: ReactNode }) {
  const score = useVisitorScore();
  return (
    <VisitorScoreContext.Provider value={score}>
      {children}
    </VisitorScoreContext.Provider>
  );
}

export function useVisitorScoreContext() {
  return useContext(VisitorScoreContext);
}
