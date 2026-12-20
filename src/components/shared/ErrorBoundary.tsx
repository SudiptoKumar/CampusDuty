import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Short label for the fallback, e.g. "Weekly Overview". */
  label?: string;
  /** Compact tile fallback instead of the full-page fallback. */
  compact?: boolean;
  /** When this value changes (e.g. route pathname), a tripped
   *  boundary resets so navigating away recovers without a reload. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Last line of defence against a blank page: a render/effect throw in
 * one tile (or a whole route) shows a clear fallback with a retry,
 * never an empty screen. The error detail stays in the console; the
 * UI shows no internals.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', this.props.label ?? 'section', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private retry = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;
    const label = this.props.label ?? 'This section';
    if (this.props.compact) {
      return (
        <div className="liquid-glass-card p-4 text-center" role="alert">
          <p className="text-sm font-medium">{label} could not load</p>
          <button
            type="button"
            onClick={this.retry}
            className="mt-3 min-h-[44px] rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            Try again
          </button>
        </div>
      );
    }
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center p-6 text-center" role="alert">
        <h1 className="text-xl font-semibold">{label} could not load</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Something went wrong while showing this page. Your data is safe.
        </p>
        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={this.retry}
            className="min-h-[44px] rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] rounded-md border border-border px-5 text-sm font-medium"
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
