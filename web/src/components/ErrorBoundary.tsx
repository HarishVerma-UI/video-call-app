import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode }
interface State { hasError: boolean }

/**
 * Top-level safety net: if any part of the UI throws while rendering, show a
 * friendly fallback with a reload instead of a blank white screen. Without this,
 * a single render error anywhere takes down the whole app.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Log for debugging; a real deployment can forward this to an error service.
    console.error('Unhandled UI error:', error, info.componentStack);
  }

  private reload = () => window.location.reload();

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}
      >
        <div style={{ maxWidth: 420 }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Something went wrong</h1>
          <p style={{ opacity: 0.75, margin: '0 0 20px', lineHeight: 1.5 }}>
            The page hit an unexpected error. Reloading usually fixes it — if it keeps happening, please let us know.
          </p>
          <button
            type="button"
            onClick={this.reload}
            style={{ padding: '10px 18px', borderRadius: 8, border: 'none', background: '#6366f1', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
