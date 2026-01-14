import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import BenefitsPage from "@/pages/benefits";
import HowItWorksPage from "@/pages/how-it-works";
import SupportPage from "@/pages/support";
import StoriesPage from "@/pages/stories";
import CaseStudyPage from "@/pages/case-study";
import StoryLenePage from "@/pages/story-lene";
import Logos from "@/pages/logos";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/fordeler" component={BenefitsPage} />
      <Route path="/slik-fungerer-det" component={HowItWorksPage} />
      <Route path="/support" component={SupportPage} />
      <Route path="/historier" component={StoriesPage} />
      <Route path="/historier/marianne" component={CaseStudyPage} />
      <Route path="/historier/lene" component={StoryLenePage} />
      <Route path="/logos" component={Logos} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
