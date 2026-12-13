import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider';

export interface ErrorReportPayload {
  error: Error;
  componentStack?: string | null;
  region: string;
  timestamp: string;
}

export type ErrorReporter = (payload: ErrorReportPayload) => void;

const registeredReporters = new Set<ErrorReporter>();

export function registerErrorReporter(reporter: ErrorReporter): () => void {
  registeredReporters.add(reporter);
  return () => {
    registeredReporters.delete(reporter);
  };
}

export function reportBoundaryError(payload: ErrorReportPayload): void {
  registeredReporters.forEach((reporter) => {
    try {
      reporter(payload);
    } catch {
      // Never allow an error reporter to throw inside an ErrorBoundary.
    }
  });
}

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  region: string;
  variant?: 'route' | 'widget';
  title?: string;
  description?: string;
  onError?: ErrorReporter;
  onNavigateHome?: () => void;
  homeLabel?: string;
  resetKey?: string | number;
  fallback?: React.ReactNode | ((reset: () => void, error: Error) => React.ReactNode);
}

interface ErrorBoundaryState {
  error: Error | null;
}

interface FallbackProps {
  region: string;
  variant: 'route' | 'widget';
  error: Error;
  title?: string;
  description?: string;
  onRetry: () => void;
  onNavigateHome?: () => void;
  homeLabel?: string;
}

const BoundaryFallback: React.FC<FallbackProps> = ({
  region,
  variant,
  error,
  title,
  description,
  onRetry,
  onNavigateHome,
  homeLabel,
}) => {
  const { t, dir } = useI18n();
  const resolvedTitle =
    title ??
    t(variant === 'route' ? 'errorBoundary.route.title' : 'errorBoundary.widget.title');
  const resolvedDescription = description ?? t('errorBoundary.description');
  const isCompact = variant === 'widget';

  return (
    <div
      role="alert"
      dir={dir}
      data-error-boundary={region}
      className={
        isCompact
          ? 'rounded-xl border border-danger/30 bg-surface p-5 text-start shadow-xs'
          : 'mx-auto my-8 max-w-xl rounded-2xl border border-danger/30 bg-surface p-8 text-start shadow-sm'
      }
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-danger/10 text-danger"
        >
          <AlertTriangle className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className={isCompact ? 'text-sm font-semibold text-ink' : 'text-lg font-semibold text-ink'}>
            {resolvedTitle}
          </h2>
          <p className="text-sm text-ink-muted">{resolvedDescription}</p>
          <p className="rounded-md bg-surface-muted px-2.5 py-1.5 font-mono text-xs text-ink-subtle break-words">
            {t('errorBoundary.detailsLabel')}: {region} — {error.message || 'Unknown error'}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-strong transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('errorBoundary.action.retry')}
            </button>
            {onNavigateHome ? (
              <button
                type="button"
                onClick={onNavigateHome}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
              >
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                {homeLabel ?? t('errorBoundary.action.overview')}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const payload: ErrorReportPayload = {
      error,
      componentStack: info.componentStack,
      region: this.props.region,
      timestamp: new Date().toISOString(),
    };
    this.props.onError?.(payload);
    reportBoundaryError(payload);
  }

  private handleReset = () => {
    this.setState({ error: null });
  };

  render(): React.ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    if (typeof this.props.fallback === 'function') {
      return this.props.fallback(this.handleReset, error);
    }
    if (this.props.fallback) {
      return this.props.fallback;
    }

    return (
      <BoundaryFallback
        region={this.props.region}
        variant={this.props.variant ?? 'route'}
        error={error}
        title={this.props.title}
        description={this.props.description}
        onRetry={this.handleReset}
        onNavigateHome={this.props.onNavigateHome}
        homeLabel={this.props.homeLabel}
      />
    );
  }
}
