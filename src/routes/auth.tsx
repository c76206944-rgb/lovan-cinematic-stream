import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { COUNTRIES } from "@/lib/countries";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Sign in | LOVAN" },
      { name: "description", content: "Sign in to your LOVAN account." },
      { property: "og:title", content: "Sign in | LOVAN" },
      { property: "og:description", content: "Sign in to your LOVAN account." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (mode === "up" && !countryCode) {
      setError("Please choose your country to create an account.");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const result =
        mode === "in"
          ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
          : await supabase.auth.signUp({
              email: email.trim(),
              password,
              options: {
                emailRedirectTo: window.location.origin,
                data: { country_code: countryCode },
              },
            });

      if (result.error) throw result.error;

      // Supabase returns a user but no session when email confirmation is
      // required. Do not send that visitor to a profile page they cannot access.
      if (mode === "up" && !result.data.session) {
        setNotice("Your account request was received. Check your email and confirm your address, then return here to sign in.");
        return;
      }

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const userId = userData.user?.id;
      if (!userId) {
        setNotice("Check your email to finish confirming your account, then sign in here.");
        return;
      }

      // The database trigger creates the profile at signup. Upsert here as a
      // safe repair path for older accounts whose profile row is missing.
      const profileValues: { user_id: string; country_code?: string; updated_at: string } = {
        user_id: userId,
        updated_at: new Date().toISOString(),
      };
      if (mode === "up" || countryCode) profileValues.country_code = countryCode;

      const { error: profileError } = await supabase
        .from("profiles")
        .upsert(profileValues, { onConflict: "user_id" });
      if (profileError) {
        console.error("LOVAN profile upsert failed:", profileError);
        setNotice("You are signed in, but your profile is still being prepared. Please open Profile or refresh once.");
      }

      // These role checks must never prevent a normal viewer from signing in.
      let isStaff = false;
      try {
        await supabase.rpc("claim_owner_admin");
        const { data } = await supabase.rpc("is_staff", { _user_id: userId });
        isStaff = Boolean(data);
      } catch (roleError) {
        console.warn("LOVAN staff lookup failed; opening the viewer profile.", roleError);
      }

      await navigate({ to: isStaff ? "/admin" : "/profile" });
    } catch (submitError) {
      const message =
        submitError instanceof Error ? submitError.message : "We couldn't complete sign in. Please try again.";
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-20 sm:px-6">
      <h1 className="text-2xl font-semibold text-foreground">
        {mode === "in" ? "Sign in" : "Create account"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Use your account email and password.
      </p>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <div>
          <label htmlFor="email" className="text-sm text-muted-foreground">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>
        {mode === "up" ? (
          <div>
            <label htmlFor="country" className="text-sm text-muted-foreground">Your country</label>
            <select
              id="country"
              required
              value={countryCode}
              onChange={(event) => setCountryCode(event.target.value)}
              className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
            >
              <option value="" disabled>Choose your country</option>
              {COUNTRIES.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">Choose your country for your regional catalogue.</p>
          </div>
        ) : null}
        <div>
          <label htmlFor="password" className="text-sm text-muted-foreground">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>
        {error ? <p role="alert" className="text-sm text-primary">{error}</p> : null}
        {notice ? <p role="status" className="text-sm text-muted-foreground">{notice}</p> : null}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Please wait" : mode === "in" ? "Sign in" : "Create account"}
        </button>
      </form>
      <button
        type="button"
        onClick={() => {
          setMode(mode === "in" ? "up" : "in");
          setError(null);
          setNotice(null);
        }}
        className="mt-6 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        {mode === "in" ? "Create an account instead" : "I already have an account"}
      </button>
    </div>
  );
}
