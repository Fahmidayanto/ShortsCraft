import React, { Component } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, Copy, Check } from 'lucide-react';

/**
 * ShortsCraft Production Error Boundary
 * Prevents application white-screens by catching rendering exceptions
 * and displaying an interactive, user-friendly recovery interface.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo });
    console.error('[ShortsCraft ErrorBoundary] Caught render exception:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetState = () => {
    try {
      localStorage.removeItem('os_editor_settings');
      localStorage.removeItem('os_active_job');
      sessionStorage.clear();
    } catch (_) {}
    window.location.href = '/';
  };

  handleCopyError = () => {
    const errorDetails = [
      `Error: ${this.state.error?.toString() || 'Unknown'}`,
      `Component Stack: ${this.state.errorInfo?.componentStack || 'No stack'}`,
      `URL: ${window.location.href}`,
      `Time: ${new Date().toISOString()}`,
    ].join('\n');

    navigator.clipboard?.writeText(errorDetails).then(() => {
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    }).catch(() => {});
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090D16] text-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#0F172A]/90 border border-red-500/20 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl animate-fade">
            <div className="w-12 h-12 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 mb-5">
              <AlertTriangle size={24} />
            </div>

            <h2 className="text-xl font-bold text-white mb-2">
              Something went wrong in Studio
            </h2>
            <p className="text-sm text-slate-400 mb-5 leading-relaxed">
              An unexpected render error occurred. Your work on the server is preserved. You can refresh or reset editor cache.
            </p>

            {this.state.error && (
              <div className="bg-black/40 border border-white/5 rounded-xl p-3.5 mb-6 text-xs font-mono text-red-300/90 overflow-x-auto max-h-32 select-all">
                {this.state.error.message || this.state.error.toString()}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={this.handleReload}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-xl transition-colors shadow-lg shadow-blue-600/20"
              >
                <RefreshCw size={16} /> Reload Studio
              </button>

              <button
                onClick={this.handleResetState}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-slate-300 text-sm font-medium rounded-xl border border-white/10 transition-colors"
                title="Clears corrupted local cache and reloads"
              >
                <RotateCcw size={16} /> Reset State
              </button>

              <button
                onClick={this.handleCopyError}
                className="p-2.5 bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white rounded-xl border border-white/10 transition-colors"
                title="Copy error details to clipboard"
              >
                {this.state.copied ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
