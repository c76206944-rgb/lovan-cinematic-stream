import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    // Admin authorization is checked inside the admin page after its owner-claim
    // step. Avoid running is_staff twice during route loading; the duplicate RPC
    // could leave the authenticated studio stuck before its own access check.
    return { user: data.user };
  },
  component: () => <Outlet />,
});
