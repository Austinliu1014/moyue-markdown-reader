import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error?: Error;
  stack?: string;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ error, stack: info.componentStack ?? undefined });
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main className="startup-error">
        <h1>墨阅渲染失败</h1>
        <p>界面渲染时发生错误，下面是可复制的诊断信息。</p>
        <pre>
          {this.state.error.name}: {this.state.error.message}
          {"\n"}
          {this.state.error.stack}
          {this.state.stack}
        </pre>
      </main>
    );
  }
}
