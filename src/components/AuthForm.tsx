import { useState, type FormEvent } from "react";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { supabase } from "../supabase";

type Mode = "signIn" | "signUp";

const MIN_PASSWORD = 6; // Supabase's default minimum

/** Email + password sign-in and sign-up. A successful sign-in updates the session in App. */
export default function AuthForm() {
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isSignUp = mode === "signUp";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        // With "Confirm email" on, there is no session until the link is clicked.
        if (!data.session) {
          setNotice(`We sent a confirmation link to ${email}. Open it, then sign in.`);
          setMode("signIn");
          setPassword("");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function switchMode() {
    setMode(isSignUp ? "signIn" : "signUp");
    setError(null);
    setNotice(null);
  }

  const inputClass =
    "mt-2 w-full border border-black px-4 py-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 disabled:bg-neutral-100";

  return (
    <section className="mx-auto mt-12 max-w-md border border-black p-6 sm:p-10">
      <h1 className="text-3xl font-medium sm:text-4xl">{isSignUp ? "Create account" : "Sign in"}</h1>
      <p className="mt-2 text-sm text-neutral-500">
        {isSignUp ? "Use your email and a password." : "Sign in to use Virtual Try-On."}
      </p>

      <form onSubmit={submit} className="mt-8 flex flex-col gap-5">
        <label className="text-xs font-medium uppercase tracking-[0.18em]">
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            className={inputClass}
          />
        </label>
        <label className="text-xs font-medium uppercase tracking-[0.18em]">
          Password
          <input
            type="password"
            required
            minLength={MIN_PASSWORD}
            autoComplete={isSignUp ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
            className={inputClass}
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="flex items-center justify-between gap-6 border border-black bg-black px-6 py-4 text-sm font-medium uppercase tracking-[0.15em] text-white disabled:cursor-not-allowed disabled:border-neutral-400 disabled:bg-neutral-400"
        >
          {isSignUp ? "Create account" : "Sign in"}
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          ) : isSignUp ? (
            <UserPlus className="h-5 w-5" strokeWidth={1.5} aria-hidden />
          ) : (
            <LogIn className="h-5 w-5" strokeWidth={1.5} aria-hidden />
          )}
        </button>
      </form>

      <p className="mt-6 text-sm">
        {isSignUp ? "Already have an account?" : "New here?"}{" "}
        <button type="button" onClick={switchMode} disabled={busy} className="underline underline-offset-4">
          {isSignUp ? "Sign in" : "Create an account"}
        </button>
      </p>
    </section>
  );
}
