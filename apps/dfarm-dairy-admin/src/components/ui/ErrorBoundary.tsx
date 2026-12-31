import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode; resetKey?: string },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; resetKey?: string }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    }
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' })
    }
  }

  componentDidCatch(error: Error) {
    // Log sanitized error message without sensitive tokens
    console.error('[DFarm UI ErrorBoundary]', error?.name || 'Error', error?.message || '')
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50/80 p-6 text-left shadow-xs my-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle size={22} className="text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-2">
              <h2 className="text-base font-black text-rose-950">
                Unable to display this screen
              </h2>
              <p className="text-xs text-rose-800 leading-relaxed">
                A display error occurred while rendering this module. Navigation remains available — try reloading this page or switching to another menu.
              </p>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-300 text-xs font-bold text-rose-900 hover:bg-rose-100 cursor-pointer"
              >
                <RefreshCw size={13} />
                Retry View
              </button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
