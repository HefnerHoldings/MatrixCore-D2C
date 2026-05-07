import { Component, type ReactNode, type ErrorInfo } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import i18n from "@/i18n";

import { useTranslation } from "react-i18next";
interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[ErrorBoundary]", error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      const title = this.props.fallbackTitle || i18n.t("shared.errorBoundary.defaultTitle", "Noe gikk galt");
      return (
        <div className="flex flex-col items-center justify-center p-8 bg-white border border-stone-200 rounded text-center" data-testid="error-boundary-fallback">
          <AlertTriangle size={32} className="text-stone-400 mb-3" />
          <h3 className="text-sm font-semibold text-stone-800 mb-1">{title}</h3>
          <p className="text-xs text-stone-500 mb-4 max-w-sm">
            {i18n.t("shared.errorBoundary.unexpectedError", "En uventet feil oppstod i denne seksjonen. Resten av applikasjonen fungerer fortsatt.")}
          </p>
          {this.state.error && (
            <p className="text-[10px] text-stone-400 mb-4 font-mono max-w-md truncate">
              {this.state.error.message}
            </p>
          )}
          <button
            onClick={this.handleReset}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-stone-800 text-white hover:bg-stone-700 transition-colors"
            data-testid="button-error-reset"
          >
            <RefreshCw size={12} />
            {i18n.t("common.tryAgain", t("errorBoundary:proevIgjen"))}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
