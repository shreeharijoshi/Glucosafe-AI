// src/App.jsx
// The main component. Uses React's useState to switch between pages.
// Each page is its own separate function defined below the main App function.
// This is called "conditional rendering" — only one page shows at a time.

import { useState, useEffect, useRef } from 'react'

const AUTH_TOKEN_STORAGE_KEY = 'glucosafe_access_token'

// ─── MAIN APP ────────────────────────────────────────────────────────────────
function App() {

  // currentPage holds the name of whichever page is currently visible.
  // useState('calculator') means the Calculator page is shown on first load.
  const [currentPage, setCurrentPage] = useState('calculator')
  const [auth, setAuth] = useState(null)
  const [sessionStatus, setSessionStatus] = useState('checking')
  const [sessionNotice, setSessionNotice] = useState('')
  const [sessionCheckAttempt, setSessionCheckAttempt] = useState(0)
  const [pendingPredictionRetry, setPendingPredictionRetry] = useState(null)

  useEffect(() => {
    let isActive = true
    const controller = new AbortController()

    async function restoreSession() {
      let accessToken
      try {
        accessToken = window.sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY)
      } catch {
        if (isActive) {
          setSessionStatus('unavailable')
          setSessionNotice('Browser session storage is unavailable. Sign in again after enabling it.')
        }
        return
      }

      if (!accessToken) {
        if (isActive) {
          setAuth(null)
          setSessionStatus('anonymous')
          setSessionNotice('')
        }
        return
      }

      if (isActive) {
        setAuth(null)
        setSessionStatus('checking')
        setSessionNotice('')
      }

      try {
        const response = await fetch('/auth/me', {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
        })

        if (response.status === 401) {
          let tokenCleared = true
          try {
            window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
          } catch {
            tokenCleared = false
          }

          if (isActive) {
            setAuth(null)
            setSessionStatus(tokenCleared ? 'anonymous' : 'unavailable')
            setSessionNotice(tokenCleared
              ? 'Your session expired or is invalid. Please log in again.'
              : 'Your session expired, but the saved token could not be cleared. Please enable browser session storage.')
          }
          return
        }

        const user = await readAuthResponse(response, 'Could not verify your saved session.')
        if (!Number.isInteger(user.user_id) || typeof user.username !== 'string') {
          throw new Error('The authentication API returned an unexpected user response.')
        }

        if (isActive) {
          setAuth({ accessToken, user })
          setSessionStatus('authenticated')
          setSessionNotice('')
        }
      } catch (error) {
        if (error?.name === 'AbortError') {
          return
        }
        if (isActive) {
          setAuth(null)
          setSessionStatus('unavailable')
          setSessionNotice(authRequestError(
            error,
            'Could not verify your saved session. Check your connection and retry.'
          ))
        }
      }
    }

    restoreSession()

    return () => {
      isActive = false
      controller.abort()
    }
  }, [sessionCheckAttempt])

  function handlePageNavigation(page) {
    setCurrentPage(page)
    window.scrollTo(0, 0)
  }

  function handleAuthentication(accessToken, user) {
    try {
      window.sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, accessToken)
    } catch {
      throw new Error('Login succeeded, but this browser could not save the session. Enable session storage and try again.')
    }

    setAuth({ accessToken, user })
    setSessionStatus('authenticated')
    setSessionNotice('')
    setPendingPredictionRetry(previous => (
      previous?.userId === user.user_id ? previous : null
    ))
    handlePageNavigation('calculator')
  }

  function handleLogout(notice = '', preservePendingPrediction = false) {
    let tokenCleared = true
    try {
      window.sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
    } catch {
      tokenCleared = false
    }

    setAuth(null)
    setSessionStatus('anonymous')
    if (!preservePendingPrediction) {
      setPendingPredictionRetry(null)
    }
    setSessionNotice(tokenCleared
      ? notice
      : 'You are logged out, but the saved token could not be cleared. Enable browser session storage and clear this tab’s site data.')
    handlePageNavigation('calculator')
  }

  function handleSessionExpired(
    savedReadingCount = 0,
    savedRequestKey = null,
    savedOption = 'full',
    savedReadings = null
  ) {
    const canRetrySavedPrediction = savedReadingCount > 0
      && typeof savedRequestKey === 'string'
      && savedReadings
      && Number.isInteger(auth?.user?.user_id)
    if (canRetrySavedPrediction) {
      setPendingPredictionRetry({
        readingCount: savedReadingCount,
        requestKey: savedRequestKey,
        option: savedOption,
        readings: savedReadings,
        userId: auth.user.user_id,
      })
    }
    handleLogout(canRetrySavedPrediction
      ? 'Your session expired after the readings were saved. Log in again, then return here to retry prediction without saving them again.'
      : 'Your session expired or is invalid. Please log in again.', canRetrySavedPrediction)
  }

  function retrySessionVerification() {
    setSessionNotice('')
    setSessionStatus('checking')
    setSessionCheckAttempt(attempt => attempt + 1)
  }

  // This small helper returns the right CSS class for each nav button.
  // If the button matches the current page, we add the '--active' class
  // so it gets highlighted in the nav bar.
  function navClass(page) {
    return currentPage === page
      ? 'nav-link nav-link--active'
      : 'nav-link'
  }

  return (
    <div className="app">

      <a className="skip-link" href="#main-content">Skip to main content</a>

      {/* ── HEADER ──────────────────────────────────────────────────────── */}
      {/* The header is sticky — it stays visible as the user scrolls. */}
      <header className="header">
        <div className="header-inner">

          {/* Brand name with health symbol */}
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">⚕</span>
            <span className="brand-name">GlucoSafe AI</span>
          </div>

          {/* Navigation — clicking each button sets a new currentPage value */}
          <nav className="nav" aria-label="Main navigation">
            <div className="nav-links">
              <button
                className={navClass('calculator')}
                aria-current={currentPage === 'calculator' ? 'page' : undefined}
                onClick={() => handlePageNavigation('calculator')}
              >
                Carb Calculator
              </button>
              <button
                className={navClass('hypoglycemia')}
                aria-current={currentPage === 'hypoglycemia' ? 'page' : undefined}
                onClick={() => handlePageNavigation('hypoglycemia')}
              >
                Hypoglycemia Risk
              </button>
              <button
                className={navClass('key-terms')}
                aria-current={currentPage === 'key-terms' ? 'page' : undefined}
                onClick={() => handlePageNavigation('key-terms')}
              >
                Key Terms
              </button>
            </div>
            {sessionStatus === 'checking' ? (
              <div className="nav-auth">
                <span className="nav-session-status" role="status">Checking session…</span>
              </div>
            ) : auth && sessionStatus === 'authenticated' ? (
              <div className="nav-auth">
                <span className="nav-user" title={`Signed in as ${auth.user.username}`}>
                  {auth.user.username}
                </span>
                <button
                  className="nav-link nav-logout"
                  type="button"
                  onClick={() => handleLogout()}
                >
                  Log out
                </button>
              </div>
            ) : (
              <div className="nav-auth">
                <button
                  className={`${navClass('login')} nav-auth-button`}
                  aria-current={currentPage === 'login' ? 'page' : undefined}
                  onClick={() => handlePageNavigation('login')}
                >
                  Login
                </button>
                <button
                  className={`${navClass('register')} nav-auth-button`}
                  aria-current={currentPage === 'register' ? 'page' : undefined}
                  onClick={() => handlePageNavigation('register')}
                >
                  Register
                </button>
              </div>
            )}
          </nav>

        </div>
      </header>

      {sessionNotice && (
        <div className="auth-session-notice" role={sessionStatus === 'unavailable' ? 'alert' : 'status'}>
          <span>{sessionNotice}</span>
          {sessionStatus === 'unavailable' && (
            <button type="button" className="auth-session-retry" onClick={retrySessionVerification}>
              Retry
            </button>
          )}
        </div>
      )}

      {/* ── PAGE CONTENT ────────────────────────────────────────────────────
          Only the page whose name matches currentPage is rendered.
          The others are completely hidden (not just invisible — not rendered).
          The && operator means: "if the left side is true, show the right side". */}
      {currentPage === 'calculator'   && <CalculatorPage />}
      {currentPage === 'hypoglycemia' && (
        <HypoglycemiaPage
          accessToken={auth?.accessToken}
          pendingPredictionRetry={pendingPredictionRetry?.userId === auth?.user?.user_id ? pendingPredictionRetry : null}
          onPredictionRetryCompleted={() => setPendingPredictionRetry(null)}
          onSessionExpired={handleSessionExpired}
        />
      )}
      {currentPage === 'key-terms'    && <KeyTermsPage />}
      {currentPage === 'login' && (
        <LoginPage
          onAuthenticated={handleAuthentication}
          onNavigateToRegister={() => handlePageNavigation('register')}
        />
      )}
      {currentPage === 'register' && (
        <RegistrationPage
          onNavigateToLogin={() => handlePageNavigation('login')}
        />
      )}

      <footer className="footer" />

    </div>
  )
}

function getAuthErrorMessage(detail, fallback) {
  if (typeof detail === 'string' && detail) {
    return detail
  }

  if (Array.isArray(detail)) {
    const messages = detail.map(issue => {
      const field = Array.isArray(issue.loc)
        ? issue.loc.filter(part => part !== 'body').join('.')
        : ''
      return [field, issue.msg].filter(Boolean).join(': ')
    }).filter(Boolean)

    if (messages.length > 0) {
      return messages.join(' ')
    }
  }

  return fallback
}

async function readAuthResponse(response, fallback) {
  const responseText = await response.text()
  let data = null

  if (responseText) {
    try {
      data = JSON.parse(responseText)
    } catch {
      if (response.ok) {
        throw new Error('The authentication API returned an unreadable response.')
      }
    }
  }

  if (!response.ok) {
    if (response.status === 409) {
      throw new Error('That username is already registered. Choose another.')
    }

    throw new Error(
      getAuthErrorMessage(data?.detail, `${fallback} (HTTP ${response.status}).`)
    )
  }

  if (!data || typeof data !== 'object') {
    throw new Error('The authentication API returned an unexpected response.')
  }

  return data
}

function authRequestError(error, fallback) {
  if (error instanceof TypeError) {
    return 'Could not connect to the authentication API. Check that the backend is running.'
  }
  return error instanceof Error ? error.message : fallback
}

function LoginPage({ onAuthenticated, onNavigateToRegister }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const submissionInProgress = useRef(false)

  async function handleSubmit(event) {
    event.preventDefault()
    if (submissionInProgress.current) {
      return
    }
    submissionInProgress.current = true
    setErrorMessage('')
    setIsLoading(true)

    try {
      const tokenResponse = await fetch('/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ username, password }),
      })
      const tokenData = await readAuthResponse(tokenResponse, 'Login failed.')
      if (
        typeof tokenData.access_token !== 'string'
        || typeof tokenData.token_type !== 'string'
        || tokenData.token_type.toLowerCase() !== 'bearer'
      ) {
        throw new Error('The authentication API returned an unexpected token response.')
      }

      const userResponse = await fetch('/auth/me', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      })
      const user = await readAuthResponse(userResponse, 'Could not load the signed-in user.')
      if (!Number.isInteger(user.user_id) || typeof user.username !== 'string') {
        throw new Error('The authentication API returned an unexpected user response.')
      }

      onAuthenticated(tokenData.access_token, user)
    } catch (error) {
      setErrorMessage(authRequestError(error, 'Login failed. Please try again.'))
    } finally {
      submissionInProgress.current = false
      setIsLoading(false)
    }
  }

  return (
    <main className="main-content auth-main-content" id="main-content" tabIndex={-1}>
      <section className="auth-page">
        <div className="card auth-card" aria-labelledby="login-title">
          <h1 className="card-title" id="login-title">Login</h1>
          <p className="card-subtitle">Sign in to your GlucoSafe AI account.</p>

          <form onSubmit={handleSubmit} aria-busy={isLoading}>
            <div className="form-group">
              <label className="form-label" htmlFor="login-username">Username</label>
              <input
                className="auth-input"
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={event => {
                  setUsername(event.target.value)
                  setErrorMessage('')
                }}
                disabled={isLoading}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="login-password">Password</label>
              <div className="auth-password-field">
                <input
                  className="auth-input"
                  id="login-password"
                  name="password"
                  type={isPasswordVisible ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={event => {
                    setPassword(event.target.value)
                    setErrorMessage('')
                  }}
                  disabled={isLoading}
                  required
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  title={isPasswordVisible ? 'Hide password' : 'Show password'}
                  aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={isPasswordVisible}
                  disabled={isLoading}
                  onClick={() => setIsPasswordVisible(visible => !visible)}
                >
                  {isPasswordVisible ? (
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                      <path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
                      <path d="M9.9 5.2A10.8 10.8 0 0112 5c5.5 0 9 7 9 7a15.8 15.8 0 01-3.1 3.8M6.2 6.2C3.9 7.8 3 12 3 12s3.5 7 9 7a10.7 10.7 0 004.1-.8" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                      <path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <p className="auth-feedback auth-feedback--error" role="alert">
                {errorMessage}
              </p>
            )}

            <button className="calculate-btn auth-submit" type="submit" disabled={isLoading}>
              {isLoading ? 'Signing in…' : 'Login'}
            </button>
          </form>

          <p className="auth-switch">
            Don’t have an account?{' '}
            <button type="button" className="auth-switch-button" onClick={onNavigateToRegister}>
              Register
            </button>
          </p>
        </div>
      </section>
    </main>
  )
}

function RegistrationPage({ onNavigateToLogin }) {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const submissionInProgress = useRef(false)

  async function handleSubmit(event) {
    event.preventDefault()
    if (submissionInProgress.current) {
      return
    }
    setErrorMessage('')
    setSuccessMessage('')

    if (new TextEncoder().encode(password).length > 72) {
      setErrorMessage('Password must be at most 72 UTF-8 bytes.')
      return
    }

    submissionInProgress.current = true
    setIsLoading(true)
    try {
      const response = await fetch('/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          email: email || null,
          password,
        }),
      })
      const data = await readAuthResponse(response, 'Registration failed.')
      if (!Number.isInteger(data.user_id) || typeof data.username !== 'string') {
        throw new Error('The authentication API returned an unexpected registration response.')
      }

      setPassword('')
      setIsPasswordVisible(false)
      setSuccessMessage('Registration successful. You can now log in.')
    } catch (error) {
      setErrorMessage(authRequestError(error, 'Registration failed. Please try again.'))
    } finally {
      submissionInProgress.current = false
      setIsLoading(false)
    }
  }

  return (
    <main className="main-content auth-main-content" id="main-content" tabIndex={-1}>
      <section className="auth-page">
        <div className="card auth-card" aria-labelledby="register-title">
          <h1 className="card-title" id="register-title">Create an account</h1>
          <p className="card-subtitle">Register to get started with GlucoSafe AI.</p>

          <form onSubmit={handleSubmit} aria-busy={isLoading}>
            <div className="form-group">
              <label className="form-label" htmlFor="register-username">Username</label>
              <input
                className="auth-input"
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                minLength={1}
                maxLength={50}
                value={username}
                onChange={event => {
                  setUsername(event.target.value)
                  setErrorMessage('')
                  setSuccessMessage('')
                }}
                disabled={isLoading}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="register-email">Email (optional)</label>
              <input
                className="auth-input"
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                value={email}
                onChange={event => {
                  setEmail(event.target.value)
                  setErrorMessage('')
                  setSuccessMessage('')
                }}
                disabled={isLoading}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="register-password">Password</label>
              <div className="auth-password-field">
                <input
                  className="auth-input"
                  id="register-password"
                  name="password"
                  type={isPasswordVisible ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={event => {
                    setPassword(event.target.value)
                    setErrorMessage('')
                    setSuccessMessage('')
                  }}
                  disabled={isLoading}
                  required
                />
                <button
                  type="button"
                  className="auth-password-toggle"
                  title={isPasswordVisible ? 'Hide password' : 'Show password'}
                  aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                  aria-pressed={isPasswordVisible}
                  disabled={isLoading}
                  onClick={() => setIsPasswordVisible(visible => !visible)}
                >
                  {isPasswordVisible ? (
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                      <path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
                      <path d="M9.9 5.2A10.8 10.8 0 0112 5c5.5 0 9 7 9 7a15.8 15.8 0 01-3.1 3.8M6.2 6.2C3.9 7.8 3 12 3 12s3.5 7 9 7a10.7 10.7 0 004.1-.8" />
                    </svg>
                  ) : (
                    <svg aria-hidden="true" viewBox="0 0 24 24">
                      <path d="M3 12s3.5-7 9-7 9 7 9 7-3.5 7-9 7-9-7-9-7z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
              <p className="form-hint">Password must be no more than 72 UTF-8 bytes.</p>
            </div>

            {errorMessage && (
              <p className="auth-feedback auth-feedback--error" role="alert">
                {errorMessage}
              </p>
            )}
            {successMessage && (
              <p className="auth-feedback auth-feedback--success" role="status">
                {successMessage}
              </p>
            )}

            <button className="calculate-btn auth-submit" type="submit" disabled={isLoading}>
              {isLoading ? 'Creating account…' : 'Register'}
            </button>
          </form>

          {successMessage && (
            <button
              type="button"
              className="auth-switch-button auth-login-link"
              onClick={onNavigateToLogin}
            >
              Continue to login
            </button>
          )}
          {!successMessage && (
            <p className="auth-switch">
              Already registered?{' '}
              <button type="button" className="auth-switch-button" onClick={onNavigateToLogin}>
                Login
              </button>
            </p>
          )}
        </div>
      </section>
    </main>
  )
}

// ─── HELPER FUNCTIONS FOR NUTRITION CALCULATION ──────────────────────────────
// Extracts the numeric value from API strings like "25 g", "0E-10 g", or "95 kcal".
function parseNutrientNumber(valueText) {
  const parsed = parseFloat(valueText)
  return Number.isNaN(parsed) ? null : parsed
}

// Scales a per-100g nutrition value to the entered quantity in grams.
// Formula: Adjusted value = Value per 100 g × Entered quantity / 100
function formatScaledValue(per100gValue, quantityGrams, unit) {
  if (per100gValue === null) {
    return `— ${unit}`
  }
  const adjusted = (per100gValue * quantityGrams) / 100
  if (!Number.isFinite(adjusted)) {
    return `— ${unit}`
  }
  // Round to at most 2 decimal places and use plain notation for very large values.
  const rounded = Number(adjusted.toFixed(2))
  const formatted = rounded.toLocaleString('en-US', {
    maximumFractionDigits: 2,
    useGrouping: false,
  })
  return `${formatted} ${unit}`
}

const MIN_QUANTITY_GRAMS = 0.01
const MAX_QUANTITY_GRAMS = 5000


// ─── PAGE 1: CARB CALCULATOR ─────────────────────────────────────────────────
// This page contains the hero banner and the food lookup form with live autocomplete.
function CalculatorPage() {

  // ── State variables (Autocomplete) ────────────────────────────────────────
  // Each useState call creates one piece of memory that React watches.
  // When any of these change, React re-draws only the parts that changed.

  // What the user has typed into the search box
  const [query, setQuery] = useState('')

  // The list of food suggestions returned by the backend
  const [suggestions, setSuggestions] = useState([])

  // Controls whether the suggestion panel is visible.
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1)
  const searchWrapperRef = useRef(null)

  // True while we are waiting for the autocomplete API to reply
  const [isLoading, setIsLoading] = useState(false)

  // Holds an error message if the autocomplete request fails
  const [error, setError] = useState(null)

  // The food name the user has confirmed by clicking a suggestion
  const [selectedFood, setSelectedFood] = useState('')

  // ── State variables (Nutrition Lookup & Quantity) ─────────────────────────
  // Entered quantity in grams (stored as text so empty/invalid input is easy to check)
  const [quantityInput, setQuantityInput] = useState('100')

  // Nutrition values per 100 g returned by GET /carb_counter/{food_name}
  const [nutritionPer100g, setNutritionPer100g] = useState(null)

  // True while waiting for the nutrition lookup API to reply
  const [isLookingUp, setIsLookingUp] = useState(false)

  // Friendly message if lookup fails (404, server error, network error, or missing selection)
  const [lookupError, setLookupError] = useState('')

  // Check whether the entered quantity is a valid positive number
  const trimmedQuantity = String(quantityInput).trim()
  const parsedQuantity = Number(trimmedQuantity)
  const isQuantityValid =
    trimmedQuantity !== ''
    && Number.isFinite(parsedQuantity)
    && parsedQuantity >= MIN_QUANTITY_GRAMS
    && parsedQuantity <= MAX_QUANTITY_GRAMS
  const quantityErrorMessage = parsedQuantity > MAX_QUANTITY_GRAMS
    ? `Please enter a quantity no greater than ${MAX_QUANTITY_GRAMS} grams.`
    : `Please enter a quantity of at least ${MIN_QUANTITY_GRAMS} grams.`

  useEffect(() => {
    function handleOutsideClick(event) {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(event.target)) {
        setIsDropdownOpen(false)
        setActiveSuggestionIndex(-1)
      }
    }

    function handleEscape(event) {
      if (event.key === 'Escape') {
        setIsDropdownOpen(false)
        setActiveSuggestionIndex(-1)
      }
    }

    document.addEventListener('pointerdown', handleOutsideClick)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [])

  // ── Autocomplete effect ───────────────────────────────────────────────────
  // useEffect runs a side-effect (a fetch call) whenever `query` changes.
  // It also sets up a 300 ms delay (called "debouncing") so we do not send
  // a new request on every single keystroke — only after the user pauses.
  useEffect(() => {
    let isCurrentRequest = true

    // If fewer than 3 characters are typed, clear the suggestions and stop.
    if (query.length < 3) {
      setSuggestions([])
      setError(null)
      setIsLoading(false)
      return () => {
        isCurrentRequest = false
      }
    }

    // If the input already matches the food the user just clicked,
    // do not send another autocomplete request for it.
    if (selectedFood && query === selectedFood) {
      return () => {
        isCurrentRequest = false
      }
    }

    // Set a 300 ms timer. The actual fetch only runs after the timer fires.
    // encodeURIComponent makes the food name safe to put in a URL
    // (e.g. spaces become %20 so the URL stays valid).
    const timer = setTimeout(async () => {
      if (!isCurrentRequest) {
        return
      }
      setIsLoading(true)
      setError(null)

      try {
        const url = `/carb_counter/autocomplete?food_name=${encodeURIComponent(query)}`
        const response = await fetch(url)

        if (!isCurrentRequest) {
          return
        }

        if (!response.ok) {
          // The server replied but with an error status (e.g. 404, 500)
          throw new Error(`Server error: ${response.status}`)
        }

        const data = await response.json()
        if (!isCurrentRequest) {
          return
        }

        // data is expected to be an array like:
        // [ { name: "Apple", match_type: "exact" }, ... ]
        setSuggestions(data)
        setActiveSuggestionIndex(-1)

      } catch (err) {
        if (!isCurrentRequest) {
          return
        }

        // Something went wrong (network down, server error, etc.)
        setError('Could not load suggestions. Is the backend running?')
        setSuggestions([])
      } finally {
        if (isCurrentRequest) {
          // Always turn off the loading spinner, success or failure
          setIsLoading(false)
        }
      }
    }, 300)

    // Cleanup: if the user types again before the 300 ms timer fires,
    // cancel the old timer and ignore any request that is already in flight.
    return () => {
      isCurrentRequest = false
      clearTimeout(timer)
    }

  }, [query, selectedFood])   // <- re-run when `query` or `selectedFood` changes

  // ── Handler: user clicks a suggestion ────────────────────────────────────
  function handleSelectSuggestion(foodName) {
    const isDifferentFood = foodName !== selectedFood

    setSelectedFood(foodName)   // remember which food was chosen
    setQuery(foodName)          // put the name into the search box
    setSuggestions([])          // close the dropdown
    setIsDropdownOpen(false)
    setActiveSuggestionIndex(-1)
    setError(null)              // clear any old error message
    setIsLoading(false)         // ensure loading indicator is off
    setLookupError(
      foodName.includes('/')
        ? 'Food names containing "/" cannot currently be looked up because the existing backend endpoint does not support names containing slashes.'
        : ''
    )

    // Reset only when the user selects a different food item.
    if (isDifferentFood) {
      setQuantityInput('100')
      setNutritionPer100g(null)
    }
  }

  // ── Handler: user edits the search box ───────────────────────────────────
  function handleInputChange(event) {
    const value = event.target.value
    setQuery(value)
    setIsDropdownOpen(true)
    setActiveSuggestionIndex(-1)
    // If the user clears or edits the box, forget the previous selection and results
    if (value !== selectedFood) {
      setSelectedFood('')
      setNutritionPer100g(null)
      setLookupError('')
    }
  }

  // ── Handler: user edits the quantity box ─────────────────────────────────
  function handleQuantityChange(event) {
    setQuantityInput(event.target.value)
    if (lookupError) {
      setLookupError('')
    }
  }

  function handleSearchKeyDown(event) {
    if (event.key === 'Escape') {
      setIsDropdownOpen(false)
      setActiveSuggestionIndex(-1)
      return
    }

    if (suggestions.length === 0) {
      return
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setIsDropdownOpen(true)
      setActiveSuggestionIndex((currentIndex) =>
        currentIndex >= suggestions.length - 1 ? 0 : currentIndex + 1
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setIsDropdownOpen(true)
      setActiveSuggestionIndex((currentIndex) =>
        currentIndex <= 0 ? suggestions.length - 1 : currentIndex - 1
      )
    } else if (event.key === 'Enter' && activeSuggestionIndex >= 0) {
      event.preventDefault()
      handleSelectSuggestion(suggestions[activeSuggestionIndex].name)
    }
  }

  // ── Handler: user clicks "Look Up Nutrition" ─────────────────────────────
  async function handleLookupNutrition() {
    // 1. Make sure the user selected a food suggestion first
    if (!selectedFood) {
      setLookupError('Please select a food item from the suggestions list first.')
      return
    }

    if (selectedFood.includes('/')) {
      setLookupError('Food names containing "/" cannot currently be looked up because the existing backend endpoint does not support names containing slashes.')
      return
    }

    // 2. Make sure the entered quantity is within the supported range
    if (!isQuantityValid) {
      setLookupError(quantityErrorMessage)
      return
    }

    setIsLookingUp(true)
    setLookupError('')

    try {
      const url = `/carb_counter/${encodeURIComponent(selectedFood)}`
      const response = await fetch(url)

      if (response.status === 404) {
        throw new Error(`Nutrition details for "${selectedFood}" were not found (404).`)
      }

      if (!response.ok) {
        throw new Error(`Server error (${response.status}). Please try again.`)
      }

      const data = await response.json()

      // Store the per-100g values from the backend so quantity edits recalculate immediately
      setNutritionPer100g({
        foodName: selectedFood,
        carbohydrates: parseNutrientNumber(data.carbohydrates),
        fats: parseNutrientNumber(data.fats),
        calories: parseNutrientNumber(data.calories),
      })
    } catch (err) {
      setNutritionPer100g(null)
      if (err instanceof TypeError) {
        setLookupError('Network error: could not reach the server. Please check if the backend is running.')
      } else {
        setLookupError(err.message || 'Could not load nutrition details.')
      }
    } finally {
      setIsLookingUp(false)
    }
  }

  // ── Decide what to show inside the dropdown ───────────────────────────────
  // This variable holds the JSX for the dropdown content.
  // We work out what to show based on the current state values.
  let dropdownContent = null

  if (selectedFood && query === selectedFood) {
    // Keep the dropdown closed after the user picks a suggestion.
    dropdownContent = null
  } else if (query.length > 0 && query.length < 3) {
    // User typed 1–2 characters — tell them to keep typing
    dropdownContent = (
      <p className="ac-hint">Type at least 3 characters to search…</p>
    )
  } else if (isLoading) {
    dropdownContent = <p className="ac-hint">Searching…</p>
  } else if (error) {
    dropdownContent = <p className="ac-hint ac-error">{error}</p>
  } else if (query.length >= 3 && suggestions.length === 0) {
    dropdownContent = <p className="ac-hint">No foods found for "{query}".</p>
  } else if (suggestions.length > 0) {
    dropdownContent = (
      <ul className="ac-list" id="ac-dropdown" role="listbox" aria-label="Food suggestions">
        {suggestions.map((item, index) => (
          <li
            key={index}
            id={`food-suggestion-${index}`}
            className={`ac-item${index === activeSuggestionIndex ? ' ac-item--active' : ''}`}
            role="option"
            aria-selected={index === activeSuggestionIndex}
            onMouseEnter={() => setActiveSuggestionIndex(index)}
            onClick={() => handleSelectSuggestion(item.name)}
          >
            {/* Food name — the main text of each suggestion */}
            <span className="ac-item-name">{item.name}</span>

            {/* Match type badge — shows "exact" or "fuzzy" */}
            <span className={`ac-badge ac-badge--${item.match_type}`}>
              {item.match_type}
            </span>
          </li>
        ))}
      </ul>
    )
  }

  // ── JSX returned by CalculatorPage ───────────────────────────────────────
  return (
    <>
      {/* Hero banner — the large teal section at the top */}
      <section className="hero">
        <div className="hero-inner">
          <h1 className="hero-heading">
            Understand Your Food.<br />Make Informed Choices.
          </h1>
          <p className="hero-description">
            GlucoSafe AI helps people managing diabetes or monitoring blood sugar
            to quickly look up the carbohydrates, fats, and calories in everyday
            Indian and international foods — powered by a real nutrition database.
          </p>
        </div>
      </section>

      {/* Main content area — calculator card */}
      <main className="main-content" id="main-content" tabIndex={-1}>

        {/* ── CARB CALCULATOR CARD ──────────────────────────────────────── */}
        <div className="card calculator-card">
          <div className="card-header">
            <span className="card-icon" aria-hidden="true">🥗</span>
            <h2 className="card-title">Carb Calculator</h2>
          </div>
          <p className="card-subtitle">
            Search for a food item and enter a quantity to see its nutrition breakdown.
          </p>

          {/* ── Food search input with live autocomplete ─────────────────── */}
          <div className="form-group">
            <label className="form-label" htmlFor="food-search">
              Food Item
            </label>

            {/* search-wrapper uses position:relative so the dropdown
                can be positioned directly below the input */}
            <div className="search-wrapper" ref={searchWrapperRef}>
              <span className="search-icon" aria-hidden="true">🔍</span>
              <input
                id="food-search"
                type="text"
                className="search-input"
                placeholder="e.g. Apple, Rice, Chapati, Idli…"
                value={query}
                onChange={handleInputChange}
                onKeyDown={handleSearchKeyDown}
                onFocus={() => {
                  if (query.length > 0 && !(selectedFood && query === selectedFood)) {
                    setIsDropdownOpen(true)
                  }
                }}
                onClick={() => {
                  if (query.length > 0 && !(selectedFood && query === selectedFood)) {
                    setIsDropdownOpen(true)
                  }
                }}
                autoComplete="off"
                aria-autocomplete="list"
                aria-controls={suggestions.length > 0 ? 'ac-dropdown' : undefined}
                aria-expanded={isDropdownOpen && Boolean(dropdownContent)}
                aria-activedescendant={
                  activeSuggestionIndex >= 0
                    ? `food-suggestion-${activeSuggestionIndex}`
                    : undefined
                }
              />

              {/* Dropdown — placed inside search-wrapper so it matches the input width */}
              {dropdownContent && isDropdownOpen && (
                <div className="ac-dropdown" aria-live="polite">
                  {dropdownContent}
                </div>
              )}
            </div>
          </div>

          {/* Quantity input */}
          <div className="form-group">
            <label className="form-label" htmlFor="quantity">
              Quantity
            </label>
            <div className="quantity-wrapper">
              <input
                id="quantity"
                type="number"
                className="quantity-input"
                value={quantityInput}
                onChange={handleQuantityChange}
                min={MIN_QUANTITY_GRAMS}
                max={MAX_QUANTITY_GRAMS}
                step="any"
                aria-invalid={!isQuantityValid}
                aria-describedby={isQuantityValid ? 'quantity-hint' : 'quantity-error'}
              />
              <span className="quantity-unit">g</span>
            </div>
            {!isQuantityValid && (
              <p className="form-error" id="quantity-error" role="alert">
                {quantityErrorMessage}
              </p>
            )}
            <p className="form-hint" id="quantity-hint">
              Default is 100 g. Database nutrition values are based on 100 g and scale automatically.
            </p>
          </div>

          {/* Look Up button — fetches nutrition per 100 g for the selected food */}
          <button
            className="calculate-btn"
            type="button"
            onClick={handleLookupNutrition}
            disabled={isLookingUp}
            aria-busy={isLookingUp}
          >
            {isLookingUp ? 'Looking Up Nutrition…' : 'Look Up Nutrition'}
          </button>

          {/* Result cards — show scaled API values after lookup, or dashes before lookup */}
          <div className="results-area" aria-live="polite">
            {lookupError && (
              <p className="lookup-error" role="alert">
                {lookupError}
              </p>
            )}

            <p className={nutritionPer100g && isQuantityValid ? 'results-summary' : 'results-placeholder'}>
              {isLookingUp
                ? `Loading nutrition details for ${selectedFood}…`
                : nutritionPer100g && isQuantityValid
                  ? `Nutrition for ${nutritionPer100g.foodName} (${parsedQuantity} g, based on 100 g database values)`
                  : nutritionPer100g && !isQuantityValid
                    ? `Selected: ${nutritionPer100g.foodName}. Enter a valid quantity above to calculate values.`
                    : selectedFood
                      ? `Selected: ${selectedFood}. Click "Look Up Nutrition" to view its nutrition.`
                      : 'Select a food item above to view its nutrition information.'}
            </p>

            <div className="results-grid">

              <div className="result-card">
                <span className="result-emoji" aria-hidden="true">🌾</span>
                <span className="result-label">Carbohydrates</span>
                <span className="result-value" id="carbs-value">
                  {nutritionPer100g && isQuantityValid
                    ? formatScaledValue(nutritionPer100g.carbohydrates, parsedQuantity, 'g')
                    : '— g'}
                </span>
              </div>

              <div className="result-card">
                <span className="result-emoji" aria-hidden="true">🫒</span>
                <span className="result-label">Fats</span>
                <span className="result-value" id="fats-value">
                  {nutritionPer100g && isQuantityValid
                    ? formatScaledValue(nutritionPer100g.fats, parsedQuantity, 'g')
                    : '— g'}
                </span>
              </div>

              <div className="result-card">
                <span className="result-emoji" aria-hidden="true">⚡</span>
                <span className="result-label">Calories</span>
                <span className="result-value" id="calories-value">
                  {nutritionPer100g && isQuantityValid
                    ? formatScaledValue(nutritionPer100g.calories, parsedQuantity, 'kcal')
                    : '— kcal'}
                </span>
              </div>

            </div>
          </div>
        </div>

      </main>
    </>
  )
}


const HYPOGLYCEMIA_FIELDS = [
  { name: 'currentGlucose', key: 'reading', label: 'Current Glucose (mg/dL)' },
  { name: 'glucose5', key: 'earlier_5', label: '5 Minutes Earlier (mg/dL)' },
  { name: 'glucose10', key: 'earlier_10', label: '10 Minutes Earlier (mg/dL)' },
  { name: 'glucose15', key: 'earlier_15', label: '15 Minutes Earlier (mg/dL)' },
]

function readGlucoseValue(value, label) {
  const glucose = Number(value)
  if (value.trim() === '') {
    throw new Error(`Enter a glucose value for ${label}.`)
  }
  if (!Number.isFinite(glucose) || glucose < 20 || glucose > 600) {
    throw new Error(`${label} must be between 20 and 600 mg/dL.`)
  }
  return glucose
}

function validateHypoglycemiaInputs(readings, option) {
  const fields = option === 'single' ? HYPOGLYCEMIA_FIELDS.slice(0, 1) : HYPOGLYCEMIA_FIELDS
  const values = {}
  const errors = {}

  for (const field of fields) {
    try {
      values[field.key] = readGlucoseValue(readings[field.name], field.label)
    } catch (error) {
      errors[field.name] = error.message
    }
  }

  return { values, errors }
}

function makeHypoglycemiaRequestKey(option, values) {
  const requestValues = option === 'single'
    ? [values.reading]
    : [values.reading, values.earlier_5, values.earlier_10, values.earlier_15]

  return JSON.stringify([option, ...requestValues])
}

function getHypoglycemiaRequestKey(readings, option) {
  const { values, errors } = validateHypoglycemiaInputs(readings, option)
  return Object.keys(errors).length === 0
    ? makeHypoglycemiaRequestKey(option, values)
    : null
}

function predictionApiErrorMessage(status, data, fallback) {
  const detail = data?.detail

  if (status === 503) {
    return typeof detail === 'string'
      ? `Model A is unavailable: ${detail}`
      : 'Model A is currently unavailable. Please try again later.'
  }

  if (status === 422 && detail && typeof detail === 'object' && !Array.isArray(detail)) {
    const reason = typeof detail.reason === 'string' ? `Reason: ${detail.reason}.` : ''
    const message = typeof detail.message === 'string' ? detail.message : ''
    return [message, reason].filter(Boolean).join(' ') || `${fallback} (HTTP ${status}).`
  }

  if (Array.isArray(detail)) {
    const messages = detail.map(issue => {
      const field = Array.isArray(issue.loc)
        ? issue.loc.filter(part => part !== 'body').join('.')
        : ''
      return [field, issue.msg].filter(Boolean).join(': ')
    }).filter(Boolean)

    if (messages.length > 0) {
      return messages.join(' ')
    }
  }

  return typeof detail === 'string' && detail
    ? detail
    : `${fallback} (HTTP ${status}).`
}

async function readPredictionResponse(response, fallback) {
  const responseText = await response.text()
  let data = null

  if (responseText) {
    try {
      data = JSON.parse(responseText)
    } catch {
      if (response.ok) {
        throw new Error('The prediction API returned an unreadable response.')
      }
    }
  }

  if (!response.ok) {
    const error = new Error(predictionApiErrorMessage(response.status, data, fallback))
    error.status = response.status
    throw error
  }

  if (!data || typeof data !== 'object') {
    throw new Error('The prediction API returned an unexpected response.')
  }

  return data
}

// ─── PAGE 2: HYPOGLYCEMIA RISK ───────────────────────────────────────────────
function HypoglycemiaPage({
  accessToken,
  pendingPredictionRetry,
  onPredictionRetryCompleted,
  onSessionExpired,
}) {
  const pendingReadingCount = pendingPredictionRetry?.readingCount ?? 0
  const pendingRequestKey = pendingPredictionRetry?.requestKey ?? null
  const pendingOption = pendingPredictionRetry?.option === 'single' ? 'single' : 'full'
  const pendingReadings = pendingPredictionRetry?.readings ?? {
    currentGlucose: '',
    glucose5: '',
    glucose10: '',
    glucose15: '',
  }
  const [option, setOption] = useState(pendingOption)
  const [readings, setReadings] = useState(pendingReadings)
  const [isLoading, setIsLoading] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const [optionStates, setOptionStates] = useState(() => {
    const emptySingleState = {
      errorMessage: '',
      prediction: null,
      savedReadingCount: 0,
      savedRequestKey: null,
    }
    const emptyFullState = { ...emptySingleState }

    if (pendingReadingCount === 0) {
      return {
        single: emptySingleState,
        full: emptyFullState,
      }
    }

    const pendingState = {
      errorMessage: 'Previously saved readings are ready for a prediction-only retry.',
      prediction: null,
      savedReadingCount: pendingReadingCount,
      savedRequestKey: pendingRequestKey,
    }

    return pendingOption === 'single'
      ? { single: pendingState, full: emptyFullState }
      : { single: emptySingleState, full: pendingState }
  })
  const [fieldErrors, setFieldErrors] = useState({})
  const submissionInProgress = useRef(false)
  const isAuthenticated = Boolean(accessToken)
  const currentRequestKey = getHypoglycemiaRequestKey(readings, option)
  const currentOptionState = optionStates[option]
  const errorMessage = currentOptionState.errorMessage
  const prediction = currentOptionState.prediction
  const savedReadingCount = currentOptionState.savedReadingCount
  const savedRequestKey = currentOptionState.savedRequestKey
  const predictionPending = savedReadingCount > 0
    && !prediction
    && savedRequestKey !== null
    && currentRequestKey === savedRequestKey

  function updateOptionState(optionName, updates) {
    setOptionStates(previous => {
      const currentState = previous[optionName]
      const updatedState = typeof updates === 'function'
        ? updates(currentState)
        : updates

      return {
        ...previous,
        [optionName]: {
          ...currentState,
          ...updatedState,
        },
      }
    })
  }

  function handleReadingChange(event) {
    const { name, value } = event.target
    setReadings(previous => ({ ...previous, [name]: value }))
    setFieldErrors(previous => {
      const updated = { ...previous }
      delete updated[name]
      return updated
    })
    updateOptionState(option, previous => ({
      errorMessage: previous.savedReadingCount === 0 ? '' : previous.errorMessage,
      prediction: null,
    }))
  }

  function handleOptionChange(event) {
    setOption(event.target.value)
    setFieldErrors({})
  }

  async function requestPrediction() {
    const response = await fetch('/prediction/predict', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    const data = await readPredictionResponse(response, 'Prediction failed.')
    if (response.status !== 200) {
      throw new Error(`The prediction API returned HTTP ${response.status} instead of 200.`)
    }

    if (
      data.status !== 'success'
      || !Number.isFinite(data.risk_probability)
      || ![0, 1].includes(data.prediction)
      || !Number.isFinite(data.threshold)
    ) {
      throw new Error('The prediction API returned an unexpected response.')
    }

    return data
  }

  function handlePredictionFailure(
    error,
    readingsWereSaved,
    readingCount = savedReadingCount,
    requestKey = savedRequestKey,
    requestOption = option,
    requestReadings = readings
  ) {
    if (error?.status === 401) {
      updateOptionState(requestOption, {
        errorMessage: 'Your session expired. Please log in again.',
      })
      onSessionExpired(
        readingsWereSaved ? readingCount : 0,
        readingsWereSaved ? requestKey : null,
        requestOption,
        requestReadings
      )
      return
    }

    const message = error instanceof TypeError
      ? 'Could not connect to the prediction API. Check that the backend is running.'
      : error instanceof Error
        ? error.message
        : 'The prediction request failed. Please try again.'

    updateOptionState(requestOption, {
      errorMessage: readingsWereSaved
        ? `Your reading${readingCount === 1 ? ' has' : 's have'} already been saved, but prediction failed. ${message}`
        : `Could not save your reading${requestOption === 'single' ? '' : 's'}. ${message}`,
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submissionInProgress.current || isLoading || predictionPending) {
      return
    }
    updateOptionState(option, {
      errorMessage: '',
      prediction: null,
    })

    if (!isAuthenticated) {
      updateOptionState(option, {
        errorMessage: 'Log in before saving readings and requesting a prediction.',
      })
      return
    }

    const { values, errors } = validateHypoglycemiaInputs(readings, option)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      updateOptionState(option, {
        errorMessage: 'Check the highlighted glucose values.',
      })
      return
    }

    const expectedReadingCount = option === 'single' ? 1 : 4
    const savePath = option === 'single' ? '/prediction/single' : '/prediction/full'
    const saveBody = option === 'single' ? { reading: values.reading } : values
    const requestKey = makeHypoglycemiaRequestKey(option, values)
    let readingsWereSaved = false
    onPredictionRetryCompleted()
    submissionInProgress.current = true
    setIsLoading(true)
    setIsRetrying(false)
    updateOptionState(option, {
      savedReadingCount: 0,
      savedRequestKey: null,
    })

    try {
      const saveResponse = await fetch(savePath, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(saveBody),
      })

      if (saveResponse.ok) {
        readingsWereSaved = true
        updateOptionState(option, {
          savedReadingCount: expectedReadingCount,
          savedRequestKey: requestKey,
        })
      }

      const savedData = await readPredictionResponse(saveResponse, 'Saving readings failed.')
      if (saveResponse.status !== 201) {
        throw new Error(`The save API returned HTTP ${saveResponse.status} instead of 201.`)
      }

      const savedRows = Array.isArray(savedData) ? savedData : [savedData]
      if (
        savedRows.length !== expectedReadingCount
        || !savedRows.every(row => Number.isInteger(row.reading_id) && typeof row.recorded_at === 'string')
      ) {
        throw new Error('The save API returned an unexpected reading response.')
      }

      const result = await requestPrediction()
      updateOptionState(option, {
        prediction: result,
        savedReadingCount: 0,
        savedRequestKey: null,
      })
      onPredictionRetryCompleted()
    } catch (error) {
      handlePredictionFailure(
        error,
        readingsWereSaved,
        expectedReadingCount,
        requestKey,
        option,
        readings
      )
    } finally {
      submissionInProgress.current = false
      setIsLoading(false)
    }
  }

  async function handleRetryPrediction() {
    if (submissionInProgress.current || isLoading || !predictionPending) {
      return
    }
    if (!isAuthenticated) {
      updateOptionState(option, {
        errorMessage: 'Log in before requesting a prediction.',
      })
      return
    }

    submissionInProgress.current = true
    setIsLoading(true)
    setIsRetrying(true)
    updateOptionState(option, {
      errorMessage: '',
    })

    try {
      const result = await requestPrediction()
      updateOptionState(option, {
        prediction: result,
        savedReadingCount: 0,
        savedRequestKey: null,
        errorMessage: '',
      })
      onPredictionRetryCompleted()
    } catch (error) {
      handlePredictionFailure(error, true, savedReadingCount)
    } finally {
      submissionInProgress.current = false
      setIsLoading(false)
      setIsRetrying(false)
    }
  }

  const visibleFields = option === 'single'
    ? HYPOGLYCEMIA_FIELDS.slice(0, 1)
    : HYPOGLYCEMIA_FIELDS

  return (
    <main className="main-content hypo-main-content" id="main-content" tabIndex={-1}>
      <div className="hypo-page">
        <header className="hypo-hero">
          <span className="hypo-icon" aria-hidden="true">🩸</span>
          <h1>Hypoglycemia Risk</h1>
          <p>
            Choose one current reading or provide four readings to estimate
            whether the below-70 mg/dL target event may occur in the next 30 minutes.
          </p>
        </header>

        <section className="card hypo-form-card" aria-labelledby="hypo-form-title">
          <h2 className="card-title" id="hypo-form-title">Glucose readings</h2>

          {!isAuthenticated && (
            <p className="hypo-error" role="status">
              Log in to save readings and request a prediction.
            </p>
          )}

          <form onSubmit={handleSubmit} noValidate aria-busy={isLoading}>
            <div className="hypo-reading-grid">
              <fieldset className="hypo-reading-card">
                <legend>Prediction option</legend>
                <label className="hypo-label" htmlFor="prediction-option-single">
                  <input
                    id="prediction-option-single"
                    type="radio"
                    name="predictionOption"
                    value="single"
                    checked={option === 'single'}
                    onChange={handleOptionChange}
                    disabled={isLoading || !isAuthenticated}
                  />
                  {' '}Option 1 — Current Reading Only
                </label>
                <p className="hypo-field-hint">
                  Prediction requires suitable historical readings already saved for your account.
                </p>
                <label className="hypo-label" htmlFor="prediction-option-full">
                  <input
                    id="prediction-option-full"
                    type="radio"
                    name="predictionOption"
                    value="full"
                    checked={option === 'full'}
                    onChange={handleOptionChange}
                    disabled={isLoading || !isAuthenticated}
                  />
                  {' '}Option 2 — Four Readings
                </label>
                <p className="hypo-field-hint">
                  The backend automatically assigns timestamps to now and 5, 10, and 15 minutes earlier.
                </p>
              </fieldset>

              {visibleFields.map(field => (
                <fieldset className="hypo-reading-card" key={field.name}>
                  <legend>{field.label}</legend>
                  <label className="hypo-label" htmlFor={field.name}>{field.label}</label>
                  <input
                    className={`hypo-input${fieldErrors[field.name] ? ' hypo-input--invalid' : ''}`}
                    id={field.name}
                    name={field.name}
                    type="number"
                    min="20"
                    max="600"
                    step="any"
                    value={readings[field.name]}
                    onChange={handleReadingChange}
                    aria-invalid={Boolean(fieldErrors[field.name])}
                    aria-describedby={fieldErrors[field.name] ? `${field.name}-error` : undefined}
                    disabled={isLoading || !isAuthenticated}
                    required
                  />
                  {fieldErrors[field.name] && (
                    <p className="hypo-field-error" id={`${field.name}-error`}>
                      {fieldErrors[field.name]}
                    </p>
                  )}
                </fieldset>
              ))}
            </div>

            {errorMessage && (
              <p className="hypo-error" id="hypo-error" role="alert">{errorMessage}</p>
            )}

            {predictionPending && errorMessage && (
              <>
                <p className="hypo-field-hint" role="status">
                  {savedReadingCount === 1 ? 'The current reading has' : 'All four readings have'} been saved.
                  Retrying prediction will not save them again.
                </p>
                <button
                  className="calculate-btn hypo-submit"
                  type="button"
                  onClick={handleRetryPrediction}
                  disabled={isLoading || !isAuthenticated}
                >
                  {isRetrying ? 'Retrying prediction…' : 'Retry Prediction'}
                </button>
              </>
            )}

            <button
              className="calculate-btn hypo-submit"
              type="submit"
              disabled={isLoading || !isAuthenticated || predictionPending}
            >
              {isLoading && !isRetrying ? 'Saving readings and predicting…' : 'Predict Risk'}
            </button>
          </form>

          {prediction && (
            <section className="hypo-result" aria-labelledby="hypo-result-title" aria-live="polite">
              <h2 id="hypo-result-title">Model A response</h2>
              <dl className="hypo-result-grid">
                <div>
                  <dt>Risk probability</dt>
                  <dd>{(prediction.risk_probability * 100).toFixed(2)}%</dd>
                </div>
                <div>
                  <dt>Prediction</dt>
                  <dd>{prediction.prediction === 1 ? 'High Risk' : 'Low Risk'}</dd>
                </div>
              </dl>
              <p className="hypo-result-note">
                Prediction 1 means the model predicts its below-70 mg/dL target
                event within 30 minutes; 0 means it does not. This is a research
                estimate, not a medical diagnosis or treatment recommendation.
              </p>
            </section>
          )}
        </section>

        <aside className="hypo-disclaimer">
          This research model is not a medical device. Do not use its output to
          make treatment decisions or delay care.
        </aside>
      </div>
    </main>
  )
}


// ─── PAGE 3: KEY TERMS ───────────────────────────────────────────────────────
// Educational glossary page — same cards as the previous design,
// now on its own dedicated page with two extra terms added.
function KeyTermsPage() {
  return (
    <main className="terms-section" id="main-content" tabIndex={-1}>
      <div className="terms-inner">

        <header className="hypo-hero terms-hero">
          <h1>Key Terms</h1>
          <p>
            Not sure what these numbers mean? Here is a quick guide.
          </p>
        </header>

        <div className="terms-container">
          <div className="terms-grid">

            <div className="term-card">
              <span className="term-icon" aria-hidden="true">🌾</span>
              <h3 className="term-title">Carbohydrates</h3>
              <p className="term-body">
                Carbohydrates provide energy and can affect blood glucose.
                Nutrition information often lists them in grams per serving.
              </p>
            </div>

            <div className="term-card">
              <span className="term-icon" aria-hidden="true">📈</span>
              <h3 className="term-title">Glycaemic Index</h3>
              <p className="term-body">
                A measure of how quickly carbohydrate-containing foods may raise
                blood glucose. It is one factor and does not determine whether a
                food is suitable for a particular person.
              </p>
            </div>

            <div className="term-card">
              <span className="term-icon" aria-hidden="true">⚡</span>
              <h3 className="term-title">Calories</h3>
              <p className="term-body">
                Calories describe the energy a food provides. Individual energy
                needs vary.
              </p>
            </div>

            <div className="term-card">
              <span className="term-icon" aria-hidden="true">🫒</span>
              <h3 className="term-title">Fats</h3>
              <p className="term-body">
                Fats provide energy and help the body absorb certain vitamins.
                The type and amount of fat can affect overall health.
              </p>
            </div>

            <div className="term-card">
              <span className="term-icon" aria-hidden="true">🩸</span>
              <h3 className="term-title">Hypoglycemia</h3>
              <p className="term-body">
                A condition where blood glucose is low, often described as below
                70 mg/dL. It can cause symptoms such as dizziness, sweating, and
                confusion. Seek professional guidance for personal care advice.
              </p>
            </div>

            <div className="term-card">
              <span className="term-icon" aria-hidden="true">💉</span>
              <h3 className="term-title">Insulin</h3>
              <p className="term-body">
                A hormone that helps glucose move from the blood into cells.
                Some people with diabetes use insulin as part of a plan made
                with their healthcare professional.
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}


export default App
