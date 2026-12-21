import React from 'react';

export const ERROR_BOUNDARY_WINDOW_MS = 4000;
export const ERROR_BOUNDARY_MAX_RAPID_RECOVERIES = 4;

export function shouldAutoRecoverBoundary(
  recentTimestamps: number[],
  nowMs: number
): boolean {
  const withinWindow = recentTimestamps.filter(
    (ts) => nowMs - ts <= ERROR_BOUNDARY_WINDOW_MS
  );
  return withinWindow.length <= ERROR_BOUNDARY_MAX_RAPID_RECOVERIES;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  silent?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isRecovering: boolean;
  recoveryEpoch: number;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  private recentErrorTimes: number[] = [];
  private recoverTimer: number | null = null;

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      isRecovering: false,
      recoveryEpoch: 0,
    };
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      isRecovering: true,
    };
  }

  componentDidCatch(): void {
    if (typeof window === 'undefined') return;
    const now = Date.now();
    this.recentErrorTimes = [
      ...this.recentErrorTimes.filter((ts) => now - ts <= ERROR_BOUNDARY_WINDOW_MS),
      now,
    ];

    if (this.recoverTimer !== null) {
      window.clearTimeout(this.recoverTimer);
      this.recoverTimer = null;
    }

    const canAutoRecover = shouldAutoRecoverBoundary(this.recentErrorTimes, now);
    if (!canAutoRecover) {
      this.setState({
        hasError: true,
        isRecovering: false,
      });
      return;
    }

    // Auto-recover UI cleanly without ever pausing or interrupting active audio playback
    this.recoverTimer = window.setTimeout(() => {
      this.recoverTimer = null;
      this.setState((prev) => ({
        hasError: false,
        isRecovering: false,
        recoveryEpoch: prev.recoveryEpoch + 1,
      }));
    }, 48);
  }

  componentWillUnmount(): void {
    if (this.recoverTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.recoverTimer);
      this.recoverTimer = null;
    }
  }

  private handleManualRecover = () => {
    this.recentErrorTimes = [];
    if (this.recoverTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.recoverTimer);
      this.recoverTimer = null;
    }
    this.setState((prev) => ({
      hasError: false,
      isRecovering: false,
      recoveryEpoch: prev.recoveryEpoch + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      if (this.props.silent || this.state.isRecovering) {
        return null;
      }
      return (
        <div className="min-h-screen bg-[#0A0A0C] text-[#F4F4F5] flex flex-col items-center justify-center p-6 text-center">
          <h1 className="text-lg font-semibold mb-2">Memulihkan Tampilan</h1>
          <p className="text-sm text-[#A1A1AA] mb-5 max-w-xs">
            Audio tetap berjalan. Ketuk tombol di bawah jika tampilan belum muncul kembali.
          </p>
          <button
            type="button"
            onClick={this.handleManualRecover}
            className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#F4F4F5] text-[#0A0A0C] text-sm font-semibold active:scale-95 transition-transform"
          >
            Pulihkan Tampilan
          </button>
        </div>
      );
    }

    return <React.Fragment key={this.state.recoveryEpoch}>{this.props.children}</React.Fragment>;
  }
}
