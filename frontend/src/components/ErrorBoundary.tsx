import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw, Home, ServerCrash } from 'lucide-react';
import { createCorrelationId, createServerError } from '../utils/errorHandler';
import { useApp } from '../AppContext';

interface ErrorBoundaryProps {
  tier: 'inner' | 'outer';
  resetKey?: string;
  onErrorCaptured?: (requestId: string) => void;
  onNavigateDashboard?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  requestId: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, requestId: '' };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      requestId: createCorrelationId('req-demo-500'),
    };
  }

  componentDidCatch(): void {
    // Intentionally suppress raw stack trace exposure in user-facing UI.
    if (this.props.onErrorCaptured && this.state.requestId) {
      this.props.onErrorCaptured(this.state.requestId);
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && this.props.resetKey !== undefined && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, requestId: '' });
    }
  }

  private handleRetry = (): void => {
    if (this.props.tier === 'outer') {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, requestId: '' });
  };

  private handleDashboard = (): void => {
    if (this.props.tier === 'outer' || !this.props.onNavigateDashboard) {
      window.location.assign('/dashboard');
      return;
    }
    this.setState({ hasError: false, requestId: '' });
    this.props.onNavigateDashboard();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const requestId = this.state.requestId || 'req-demo-500-safe';
    return (
      <div className={this.props.tier === 'outer' ? 'auth-page' : ''}>
        <div className="card error-page-card" role="alert" aria-live="assertive">
          <div className="error-icon-wrap danger">
            <ServerCrash size={32} />
          </div>
          <span className="badge danger">HTTP 500 · APPLICATION RECOVERY</span>
          <h1 style={{ margin: '6px 0 4px', fontSize: 22 }}>Something Went Wrong</h1>
          <p style={{ color: 'var(--text-muted)', margin: '0 0 12px', maxWidth: 460 }}>
            An unexpected rendering error interrupted this view. Technical stack traces are hidden for security. You can safely retry or return to your dashboard.
          </p>
          <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>
            Correlation ID: <code>{requestId}</code>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={this.handleRetry}>
              <RefreshCw size={14} /> Retry View
            </button>
            <button type="button" className="btn" onClick={this.handleDashboard}>
              <Home size={14} /> Back to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export const InnerRouteErrorBoundary: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { setActiveError, clearActiveError } = useApp();

  return (
    <ErrorBoundary
      tier="inner"
      resetKey={location.pathname}
      onErrorCaptured={(requestId) => {
        const err = createServerError(location.pathname);
        err.requestId = requestId;
        setActiveError(err);
      }}
      onNavigateDashboard={() => {
        clearActiveError();
        navigate('/dashboard');
      }}
    >
      {children}
    </ErrorBoundary>
  );
};
