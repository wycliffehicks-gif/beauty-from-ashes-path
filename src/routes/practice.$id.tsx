import { Link, createFileRoute, redirect } from "@tanstack/react-router";

import { getPractice, presentPractice } from "@/content/practices";
import { usePrefs } from "@/lib/prefs";
import { usePageFocus } from "@/lib/use-page-focus";

/**
 * A single practice from the standalone registry (src/content/practices.ts).
 * Follow the current preference without writing anything back to the journey.
 * An unrecognized slug keeps the existing safe fallback: Your Journey.
 */
export const Route = createFileRoute("/practice/$id")({
  beforeLoad: ({ params }) => {
    if (!getPractice(params.id)) {
      throw redirect({ to: "/", replace: true });
    }
  },
  head: ({ params }) => {
    const practice = getPractice(params.id);
    const title = practice
      ? `${presentPractice(practice).title} — Beauty from Ashes`
      : "Practice — Beauty from Ashes";
    const description = practice?.purpose ?? "A short, repeatable practice.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { name: "robots", content: "noindex, nofollow" },
      ],
    };
  },
  component: PracticePage,
});

function PracticePage() {
  const { id } = Route.useParams();
  const contentRef = usePageFocus({ screenKey: `practice:${id}` });
  const [prefs, , ready] = usePrefs();
  const source = getPractice(id);
  if (!source) return null;
  const practice = presentPractice(source, ready && prefs.showSpiritual);

  return (
    <div className="journey-page">
      <div className="container-page flex min-h-[100dvh] flex-col">
        <header className="bfa-top-safe pb-2">
          <Link
            to="/practices"
            className="inline-link bfa-copy-support text-primary underline underline-offset-4"
          >
            ‹ Practices
          </Link>
        </header>

        <main ref={contentRef} className="flex-1 pb-10">
          <section className="space-y-8 pb-6" data-testid={`practice-${practice.id}`}>
            <header className="space-y-2">
              <h1 className="bfa-heading bfa-h1 font-serif">{practice.title}</h1>
              <p className="bfa-copy-support text-muted-foreground">{practice.duration}</p>
              <hr className="gold-seam w-24" />
              <p className="bfa-copy text-foreground">{practice.purpose}</p>
            </header>

            {practice.cautions && practice.cautions.length > 0 && (
              <section className="space-y-2">
                <h2 className="bfa-h2 font-serif">Before you begin</h2>
                <ul className="space-y-2">
                  {practice.cautions.map((caution, index) => (
                    <li
                      key={`${practice.id}-caution-${index}`}
                      className="bfa-copy-support text-muted-foreground"
                    >
                      {caution}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <ol className="space-y-3">
              {practice.steps.map((step, index) => (
                <li
                  key={`${practice.id}-step-${index}`}
                  className="rounded-lg border border-border bg-secondary/40 p-3"
                >
                  {step.heading && (
                    <p className="bfa-h3 font-serif text-foreground">{step.heading}</p>
                  )}
                  <p className="bfa-copy mt-1 text-foreground">{step.body}</p>
                </li>
              ))}
            </ol>

            <p className="bfa-copy-support text-muted-foreground">
              If this practice makes you feel worse, stop. You do not have to finish it.{" "}
              <Link to="/support" className="inline-link text-primary underline underline-offset-4">
                Support &amp; Safety
              </Link>
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}
