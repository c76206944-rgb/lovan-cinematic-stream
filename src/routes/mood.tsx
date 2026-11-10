import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { recommendTitles } from "@/lib/recommend.functions";
import { useCatalog } from "@/lib/use-catalog";
import { TitleCard } from "@/components/site/TitleCard";
import { PageHeading } from "@/components/site/TitleGrid";

export const Route = createFileRoute("/mood")({
  head: () => ({
    meta: [
      { title: "Pick by Mood | LOVAN" },
      { name: "description", content: "Choose your mood, length and energy and LOVAN picks films and series that fit tonight." },
      { property: "og:title", content: "Pick by Mood | LOVAN" },
      { property: "og:description", content: "Tell LOVAN your mood and get three titles that fit." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MoodPage,
});

const moods = ["Adrenaline rush", "Mind bender", "Cozy comfort", "Late night chill", "Heartwarming", "Dark and gritty", "Laugh out loud", "Romantic"];
const lengths = ["Quick watch under 90 minutes", "Any length", "Epic over two hours", "A series to binge"];

type Pick = { id: string; reason: string };

function MoodPage() {
  const recommend = useServerFn(recommendTitles);
  const { titles } = useCatalog();
  const [picked, setPicked] = useState<string[]>([]);
  const [length, setLength] = useState(lengths[1]!);
  const [energy, setEnergy] = useState(50);
  const [tone, setTone] = useState(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intro, setIntro] = useState<string | null>(null);
  const [picks, setPicks] = useState<Pick[]>([]);

  const toggle = (m: string) => setPicked((p) => (p.includes(m) ? p.filter((x) => x !== m) : [...p, m].slice(-3)));

  const go = async () => {
    if (!picked.length || loading) return;
    setLoading(true);
    setError(null);
    const query = `Mood: ${picked.join(", ")}. Length: ${length}. Energy ${energy}/100 (0 calm, 100 intense). Tone ${tone}/100 (0 dark, 100 light). Pick three titles.`;
    try {
      const r = await recommend({ data: { query } });
      setIntro(r.intro);
      setPicks(r.picks.slice(0, 3));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setError(/unauthor|401|sign/i.test(msg) ? "signin" : msg || "Could not load picks. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const chip = (on: boolean) =>
    `rounded-full border px-4 py-2 text-sm transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:border-primary"}`;

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-12 sm:px-6">
      <PageHeading title="Pick by Mood" description="Choose up to three moods, how long you have, and the vibe. We match you with titles from LOVAN." />

      <section className="mt-8">
        <h2 className="text-sm text-muted-foreground">How do you feel</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {moods.map((m) => (
            <button key={m} type="button" onClick={() => toggle(m)} className={chip(picked.includes(m))}>{m}</button>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-sm text-muted-foreground">How much time</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {lengths.map((l) => (
            <button key={l} type="button" onClick={() => setLength(l)} className={chip(length === l)}>{l}</button>
          ))}
        </div>
      </section>

      <section className="mt-8 grid gap-6 sm:grid-cols-2">
        <label className="block text-sm text-muted-foreground">
          Energy <span className="float-right">{energy < 35 ? "Calm" : energy > 65 ? "Intense" : "Balanced"}</span>
          <input type="range" min={0} max={100} value={energy} onChange={(e) => setEnergy(Number(e.target.value))} className="mt-2 w-full accent-primary" />
        </label>
        <label className="block text-sm text-muted-foreground">
          Tone <span className="float-right">{tone < 35 ? "Dark" : tone > 65 ? "Light" : "Mixed"}</span>
          <input type="range" min={0} max={100} value={tone} onChange={(e) => setTone(Number(e.target.value))} className="mt-2 w-full accent-primary" />
        </label>
      </section>

      <button type="button" onClick={() => void go()} disabled={!picked.length || loading}
        className="mt-8 rounded-md bg-primary px-6 py-3 text-sm font-medium text-primary-foreground disabled:opacity-50">
        {loading ? "Finding your picks..." : "Match my mood"}
      </button>

      {error === "signin" ? (
        <p className="mt-4 text-sm text-muted-foreground"><Link to="/auth" className="text-primary">Sign in</Link> to get mood picks.</p>
      ) : error ? <p className="mt-4 text-sm text-destructive">{error}</p> : null}

      {intro ? <p className="mt-10 max-w-2xl text-foreground">{intro}</p> : null}
      {picks.length ? (
        <div className="mt-6 grid gap-6 sm:grid-cols-3">
          {picks.map((p) => {
            const t = titles.find((x) => x.id === p.id);
            if (!t) return null;
            return (
              <div key={p.id}>
                <TitleCard title={t} />
                <p className="mt-2 text-sm text-muted-foreground">{p.reason}</p>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
