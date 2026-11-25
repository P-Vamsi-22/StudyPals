import { Component } from 'react'

// If something unexpected breaks while drawing the page, show a way out instead of a
// blank white screen.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('BuddyPals crashed', error, info?.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f2efe8', color: '#252820', fontFamily: 'Manrope, sans-serif' }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ fontFamily: 'Newsreader, serif', fontSize: 30, margin: '0 0 8px' }}>Something went wrong</h1>
          <p style={{ color: '#77786f', fontSize: 14, lineHeight: 1.5, margin: '0 0 20px' }}>
            The page hit an unexpected error. Reloading usually fixes it, and your data is safe on the server.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ height: 42, padding: '0 22px', border: 0, borderRadius: 6, background: '#ed6a3a', color: 'white', fontWeight: 800, cursor: 'pointer' }}
          >
            Reload
          </button>
          <p style={{ color: '#aaa49a', fontSize: 11, marginTop: 16 }}>{String(this.state.error?.message || this.state.error)}</p>
        </div>
      </div>
    )
  }
}
