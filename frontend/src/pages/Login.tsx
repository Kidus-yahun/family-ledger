import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { defaultApiBase, describeError, getApiBase, setApiBase } from "../api";
import { useAuth } from "../auth";
import { EyeIcon, EyeOffIcon, LockIcon, ShieldIcon, UserIcon } from "../icons";
import { Button, Field } from "../ui";

export function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [server, setServer] = useState(getApiBase());
  const [serverError, setServerError] = useState<string | null>(null);

  if (!loading && user) return <Navigate to="/" replace />;

  function saveServer() {
    const value = server.trim().replace(/\/+$/, "");
    if (!/^(https?:\/\/|\/)/i.test(value)) {
      setServerError("Enter an address like http://192.168.1.9:8000/api");
      return;
    }
    setApiBase(value);
    window.location.reload();
  }

  function resetServer() {
    setApiBase("");
    window.location.reload();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-shell">
      <section className="login-hero">
        <div className="login-brand">
          <svg width="40" height="40" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="16" fill="rgba(255,255,255,0.12)" />
            <path d="M18 22c0-2.2 1.8-4 4-4h22a4 4 0 0 1 4 4v6H22a4 4 0 0 0-4 4V22z" fill="#7ea6f7" />
            <path d="M18 32a4 4 0 0 1 4-4h26v16a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V32z" fill="#ffffff" />
            <circle cx="42" cy="38" r="3" fill="#2f6fed" />
          </svg>
          <span>Family Ledger</span>
        </div>
        <div className="login-hero-copy">
          <h1>The family deposit book, now in your pocket.</h1>
          <p>
            Every birr your father gives, recorded in seconds. Every deposit your mother receives, confirmed
            with one tap.
          </p>
          <ul className="login-points">
            <li>
              <ShieldIcon size={18} />
              Private to your family only
            </li>
            <li>
              <LockIcon size={18} />
              Secure accounts for each parent
            </li>
            <li>
              <UserIcon size={18} />
              Simple enough for everyone
            </li>
          </ul>
        </div>
        <div className="login-hero-card" aria-hidden="true">
          <div className="hero-card-top">
            <span>Today's deposit</span>
            <span className="hero-pill">Confirmed</span>
          </div>
          <strong>500.00 ETB</strong>
          <div className="hero-card-foot">
            <span>Recorded by Abebe</span>
            <span>09:12</span>
          </div>
        </div>
        <p className="login-hero-foot">A calm, clear record of the money that keeps the family going.</p>
      </section>

      <section className="login-panel">
        <form className="login-card" onSubmit={submit}>
          <h2>Welcome back</h2>
          <p className="login-sub">Sign in with the account your family set up for you.</p>

          <Field label="Username" htmlFor="login-username">
            <div className="input-with-icon">
              <UserIcon size={17} />
              <input
                id="login-username"
                className="input"
                autoComplete="username"
                autoCapitalize="none"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="father or mother"
                required
              />
            </div>
          </Field>

          <Field label="Password" htmlFor="login-password">
            <div className="input-with-icon input-with-action">
              <LockIcon size={17} />
              <input
                id="login-password"
                className="input"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Your password"
                required
              />
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOffIcon size={17} /> : <EyeIcon size={17} />}
              </button>
            </div>
          </Field>

          {error ? (
            <div className="form-error" role="alert">
              <span>{error}</span>
            </div>
          ) : null}

          <Button type="submit" size="lg" loading={submitting} className="login-submit">
            Sign in
          </Button>

          <p className="login-help">
            Forgotten your password? Ask the family member who manages the accounts to reset it from the admin
            page.
          </p>

          <details className="login-server">
            <summary>Server connection</summary>
            <p className="login-server-hint">
              The app connects to your family&apos;s server. Change this only if it cannot reach your records.
            </p>
            <div className="login-server-row">
              <input
                className="input"
                value={server}
                onChange={(event) => {
                  setServer(event.target.value);
                  setServerError(null);
                }}
                placeholder="http://192.168.1.9:8000/api"
                aria-label="Server address"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <Button type="button" variant="secondary" size="sm" onClick={saveServer}>
                Save
              </Button>
            </div>
            {serverError ? (
              <div className="form-error" role="alert">
                <span>{serverError}</span>
              </div>
            ) : null}
            <button type="button" className="link-btn login-server-reset" onClick={resetServer}>
              Use default ({defaultApiBase()})
            </button>
          </details>
        </form>
      </section>
    </div>
  );
}
