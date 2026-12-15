import { Brand } from "../../common/Brand";
import { loginPath } from "../../repositories/session";

export function SignIn({
  loading = false,
  unavailable = false,
  ending = false,
  logoutFailed = false,
  notice,
  retry,
}: {
  loading?: boolean;
  unavailable?: boolean;
  ending?: boolean;
  logoutFailed?: boolean;
  notice: string;
  retry: () => void;
}) {
  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <Brand />
        <h1 id="auth-title">Sign in</h1>
        <p>Access your private recruitment workspace.</p>
        {ending ? (
          <p role="status">Signing out…</p>
        ) : logoutFailed ? (
          <>
            <p className="auth-notice" role="alert">
              Sign-out could not be confirmed. Your workspace is hidden.
            </p>
            <button className="button secondary" type="button" onClick={retry}>
              Retry sign-out
            </button>
          </>
        ) : loading ? (
          <p role="status">Checking your session…</p>
        ) : unavailable ? (
          <>
            <p className="auth-notice" role="alert">
              Private sign-in is unavailable. Check the backend and
              authentication configuration.
            </p>
            <button className="button secondary" type="button" onClick={retry}>
              Try again
            </button>
          </>
        ) : (
          <>
            {notice && (
              <p className="auth-notice" role="alert">
                {notice}
              </p>
            )}
            <form method="post" action={loginPath}>
              <button className="button primary auth-google" type="submit">
                Sign in with Google
              </button>
            </form>
            <small>Only the enrolled owner can sign in.</small>
          </>
        )}
      </section>
    </main>
  );
}
