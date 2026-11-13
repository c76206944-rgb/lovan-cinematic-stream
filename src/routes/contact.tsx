import { createFileRoute, Link } from "@tanstack/react-router";

const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim();

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Contact | LOVAN" },
      { name: "description", content: "Contact LOVAN about support, film rights and press enquiries." },
      { property: "og:title", content: "Contact | LOVAN" },
      { property: "og:description", content: "Get in touch with the LOVAN team." },
    ],
  }),
  component: ContactPage,
});

function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <header className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">Contact LOVAN</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Choose the topic that best matches your question.
        </p>
      </header>
      <div className="space-y-8">
        <section>
          <h2 className="text-base font-semibold text-foreground">Viewer support</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            For playback, billing or account questions, visit the <Link to="/help" className="text-primary underline underline-offset-4">Help page</Link>.
            Include the title you were watching and what happened.
          </p>
          {supportEmail ? <a className="mt-2 inline-block text-sm font-medium text-primary underline underline-offset-4" href={"mailto:" + supportEmail}>{supportEmail}</a> : null}
        </section>
        <section>
          <h2 className="text-base font-semibold text-foreground">Filmmakers and rights holders</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            For copyright or title removal requests, use the Request removal page. For licensing and territory enquiries, contact the team using the support address below.
          </p>
          {supportEmail ? <a className="mt-2 inline-block text-sm font-medium text-primary underline underline-offset-4" href={"mailto:" + supportEmail + "?subject=LOVAN%20licensing%20enquiry"}>{supportEmail}</a> : null}
        </section>
        <section>
          <h2 className="text-base font-semibold text-foreground">Press and other enquiries</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            For interviews, press assets or general enquiries, email the LOVAN team.
          </p>
          {supportEmail ? (
            <a className="mt-2 inline-block text-sm font-medium text-primary underline underline-offset-4" href={"mailto:" + supportEmail + "?subject=LOVAN%20press%20enquiry"}>{supportEmail}</a>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">For viewer questions, visit the <Link to="/help" className="text-primary underline underline-offset-4">Help page</Link>.</p>
          )}
        </section>
      </div>
    </div>
  );
}
