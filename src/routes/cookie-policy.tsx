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
      description="LOVAN uses essential storage to operate the service. Optional analytics are enabled only when you allow them through Privacy choices in the footer."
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
          body: "Google Analytics is loaded only if you allow analytics through Privacy choices. If you keep analytics off, the analytics script is not loaded. You can change this preference at any time from the footer.",
        },
        {
          heading: "Advertising",
          body: "Advertising tags may load to support the free service. Advertising delivery is managed separately from the optional analytics preference.",
        },
      ]}
    />
  ),
});
