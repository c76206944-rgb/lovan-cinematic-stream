import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type Account = { ready: boolean; email: string | null; userId: string | null; staff: boolean; countryCode: string };

const initialAccount: Account = { ready: false, email: null, userId: null, staff: false, countryCode: "ZZ" };
const AccountContext = createContext<Account>(initialAccount);

function withTimeout<T>(promise: PromiseLike<T>, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error(`${label} timed out`)), 5000);
    promise.then(
      (value) => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

/**
 * Resolve the signed-in account once for the whole app. Keeping this at the
 * shell prevents every header, page and viewer control from making its own
 * staff lookup at the same time.
 */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Account>(initialAccount);

  useEffect(() => {
    let active = true;
    let refreshTimer: number | undefined;

    const load = async () => {
      let user: User | null = null;
      let staff = false;
      let countryCode = "ZZ";

      try {
        const { data, error } = await withTimeout(supabase.auth.getSession(), "Session lookup");
        if (error) throw error;
        user = data.session?.user ?? null;

        if (user) {
          const { data: isStaff, error: staffError } = await withTimeout(
            supabase.rpc("is_staff", { _user_id: user.id }),
            "Staff check",
          );
          // Fail closed for signed-in accounts if the staff check itself fails.
          if (staffError) throw staffError;
          staff = Boolean(isStaff);

          const { data: profile } = await withTimeout(
            supabase.from("profiles").select("country_code").eq("user_id", user.id).maybeSingle(),
            "Profile lookup",
          );
          countryCode = profile?.country_code ?? String(user.user_metadata?.["country_code"] ?? "ZZ").toUpperCase();
        }

        if (active) setState({ ready: true, email: user?.email ?? null, userId: user?.id ?? null, staff, countryCode });
      } catch (error) {
        // Never leave account.ready false forever: the app's public pages and
        // visitor analytics must still initialize if account lookup fails.
        console.warn("LOVAN account lookup failed; continuing as a public visitor.", error);
        if (active) {
          setState({
            ready: true,
            email: user?.email ?? null,
            userId: user?.id ?? null,
            // If a signed-in user's staff check failed, keep analytics disabled.
            staff: Boolean(user),
            countryCode,
          });
        }
      }
    };

    void load();
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      // Auth callbacks hold an internal lock. Refresh on the next task so a
      // session read cannot deadlock the signed-in viewer interface.
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => void load(), 0);
    });

    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({ ready: state.ready, email: state.email, userId: state.userId, staff: state.staff, countryCode: state.countryCode }),
    [state.countryCode, state.email, state.ready, state.staff, state.userId],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): Account {
  return useContext(AccountContext);
}
