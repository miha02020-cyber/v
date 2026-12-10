import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Сталася непередбачена помилка у студії.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen bg-[#0F1115] text-[#E6E9EF] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#14171D] border border-[#2A303D] rounded-lg p-6 space-y-4">
            <h1 className="text-base font-bold text-white">Виникла помилка інтерфейсу</h1>
            <p className="text-xs text-[#9AA3B5] break-words leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-[#0A0E0C] rounded"
            >
              Перезавантажити студію
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
