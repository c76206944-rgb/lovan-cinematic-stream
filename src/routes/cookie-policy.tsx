import { createFileRoute } from "@tanstack/react-router";
import { Prose } from "@/components/site/Prose";

export const Route = createFileRoute("/cookie-policy")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Cookie Policy | LOVAN" },
      { name: "description", content: "How LOVAN uses cookies and similar technologies." },
      { property: "og:title", content: "Cookie Policy | LOVAN" },
      { property: "og:description", content: "How LOVAN uses cookies." },
    ],
  }),
  component: () => (
    <Prose
      title="Cookie Policy"
      description="LOVAN uses essential storage to operate the service. Optional analytics and advertising technologies load only after you choose to allow them. You can change your choice at any time using Privacy choices in the footer."
      sections={[
        {
          heading: "Essential",
          body: "Needed to sign you in, keep your session and protect the service. These cannot be switched off.",
        },
        {
          heading: "Preferences",
          body: "Remember your language, subtitle and quality choices between visits.",
        },
        {
          heading: "Measurement",
          body: "Google Analytics is loaded only if you allow measurement. If you reject optional measurement, the analytics script is not loaded.",
        },
        {
          heading: "Advertising",
          body: "Advertising tags are loaded only if you allow advertising. Rejecting advertising keeps third-party ad scripts from loading.",
        },
      ]}
    />
  ),
});
