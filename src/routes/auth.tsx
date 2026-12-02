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

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!countryCode) {
      setError("Please choose your country to continue.");
      return;
    }
    setBusy(true);
    setError(null);
    const result =
      mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: window.location.origin, data: { country_code: countryCode } },
          });
    if (result.error) {
      setError(result.error.message);
      setBusy(false);
      return;
    }
    if (mode === "in") {
      const { data: signedIn } = await supabase.auth.getUser();
      const userId = signedIn.user?.id;
      if (userId) {
        const [{ error: profileError }, { error: metadataError }] = await Promise.all([
          supabase.from("profiles").update({ country_code: countryCode, updated_at: new Date().toISOString() }).eq("user_id", userId),
          supabase.auth.updateUser({ data: { country_code: countryCode } }),
        ]);
        if (profileError || metadataError) {
          setError(profileError?.message ?? metadataError?.message ?? "Could not save your country.");
          setBusy(false);
          return;
        }
      }
    }
    await supabase.rpc("claim_owner_admin");
    const { data: userData } = await supabase.auth.getUser();
    const { data: isStaff } = await supabase.rpc("is_staff", {
      _user_id: userData.user?.id ?? "",
    });
    setBusy(false);
    void navigate({ to: isStaff ? "/admin" : "/profile" });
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
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>
        <div>
            <label htmlFor="country" className="text-sm text-muted-foreground">Your country</label>
            <select id="country" required value={countryCode} onChange={(event) => setCountryCode(event.target.value)} className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary">
              <option value="" disabled>Choose your country</option>
              {COUNTRIES.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">Choose your country. LOVAN uses it for your regional catalogue and saves your choice to your account.</p>
          </div>
        <div>
          <label htmlFor="password" className="text-sm text-muted-foreground">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
          />
        </div>
        {error ? <p className="text-sm text-primary">{error}</p> : null}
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
        onClick={() => setMode(mode === "in" ? "up" : "in")}
        className="mt-6 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        {mode === "in" ? "Create an account instead" : "I already have an account"}
      </button>
    </div>
  );
}
