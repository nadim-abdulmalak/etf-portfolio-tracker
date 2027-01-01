import { Component } from 'react';
import { Button } from '@/components/ui/button';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('ErrorBoundary caught:', error, info);
  }

  handleReset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="max-w-xl mx-auto mt-12 p-6 rounded-lg border border-loss/30 bg-loss/10">
        <h2 className="text-lg font-semibold text-loss mb-2">Something went wrong</h2>
        <p className="text-sm text-muted-foreground mb-3">
          {error.message || String(error)}
        </p>
        <p className="text-xs text-muted-foreground mb-4">
          Your transactions are safe in the database. The other pages should still work.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={this.handleReset}>Try again</Button>
          <Button variant="ghost" size="sm" onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </div>
    );
  }
}
