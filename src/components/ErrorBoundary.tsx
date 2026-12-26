import React from 'react';
import { parseUserFacingError } from '../lib/firebase.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: parseUserFacingError(error, 'An unexpected error occurred.'),
    };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled UI Error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] px-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8 text-center">
            <h1 className="text-xl font-semibold text-slate-900">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.href = '/';
              }}
              className="mt-6 px-5 py-2.5 text-sm font-medium text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap"
            >
              Return Home
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
