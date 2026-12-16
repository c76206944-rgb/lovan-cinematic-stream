import type { Title } from "@/data/titles";

/** Feature uploaded videos first; metadata alone is not proof of an available stream. */
export function selectFeaturedTitle(titles: Title[], preferredIds: string[]): Title | undefined {
  const uploaded = titles.filter((title) => title.hasVideo);
  return preferredIds.map((id) => uploaded.find((title) => title.id === id)).find(Boolean)
    ?? uploaded[0]
    ?? titles.find((title) => title.streamStatus !== "coming_soon");
}