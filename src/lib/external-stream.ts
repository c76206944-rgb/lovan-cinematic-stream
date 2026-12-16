// Storage Access API is permitted after viewer interaction; ad popups and top navigation remain forbidden.
export const EXTERNAL_PLAYER_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-presentation allow-orientation-lock allow-storage-access-by-user-activation";
export const EXTERNAL_PLAYER_ALLOW = "autoplay; fullscreen; picture-in-picture; encrypted-media";

/** Only pass identifiers supported by each provider; never substitute a title or another film. */
export function externalStreamSources(input: {
  tmdbId: number | string | null;
  imdbId: string | null;
  isTv: boolean;
  season: number;
  episode: number;
}): string[] {
  const tmdb = String(input.tmdbId ?? "").trim();
  const validTmdb = /^[1-9]\d*$/.test(tmdb) ? tmdb : null;
  const imdb = /^tt\d+$/.test(input.imdbId ?? "") ? input.imdbId : null;
  const primary = validTmdb ?? imdb;
  if (!primary) return [];
  const season = Math.max(1, Math.trunc(input.season) || 1);
  const episode = Math.max(1, Math.trunc(input.episode) || 1);
  const sources = [input.isTv
    ? `https://vidsrc.to/embed/tv/${primary}/${season}/${episode}`
    : `https://vidsrc.to/embed/movie/${primary}`];
  if (validTmdb) sources.push(input.isTv
    ? `https://vidlink.pro/tv/${validTmdb}/${season}/${episode}?primaryColor=F2A93B&secondaryColor=0D0D11&iconColor=F2A93B&icons=vid&autoplay=false`
    : `https://vidlink.pro/movie/${validTmdb}?primaryColor=F2A93B&secondaryColor=0D0D11&iconColor=F2A93B&icons=vid&autoplay=false`);
  return sources;
}