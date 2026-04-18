import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Top-level React error boundary. Catches render-time exceptions in any
 * descendant tree and shows a recoverable fallback instead of leaving the
 * user staring at a blank screen. Logs to the browser console so we can
 * still see the stack in DevTools / sentry-style logs.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  handleReload = (): void => {
    this.setState({ error: null });
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "2rem",
          background: "#0b0b10",
          color: "#f3f4f6",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
        }}
      >
        <div style={{ maxWidth: 480, textAlign: "center" }}>
          <h1 style={{ fontSize: "1.5rem", marginBottom: "0.75rem" }}>
            Something went wrong
          </h1>
          <p style={{ opacity: 0.8, marginBottom: "1.25rem", lineHeight: 1.5 }}>
            The page hit an unexpected error. Reloading usually fixes it. If it
            keeps happening, please contact support.
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              padding: "0.6rem 1.2rem",
              borderRadius: 8,
              background: "#6366f1",
              color: "white",
              border: "none",
              cursor: "pointer",
              fontSize: "0.95rem",
            }}
          >
            Reload page
          </button>
          {import.meta.env.DEV && (
            <pre
              style={{
                marginTop: "1.5rem",
                textAlign: "left",
                background: "#111827",
                padding: "0.75rem",
                borderRadius: 6,
                fontSize: "0.75rem",
                overflow: "auto",
                maxHeight: 240,
              }}
            >
              {this.state.error.stack ?? this.state.error.message}
            </pre>
          )}
        </div>
      </div>
    );
  }
}
