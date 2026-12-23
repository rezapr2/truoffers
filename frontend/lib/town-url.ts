/** A town's name in its address: "West Bromwich" → "west-bromwich". The API reads hyphens as spaces (or hyphens). */
export const townSlug = (town: string) => town.trim().toLowerCase().replace(/\s+/g, '-');

/** A town's page of takeaways, /takeaways/{town}. */
export const townHref = (town: string) => `/takeaways/${encodeURIComponent(townSlug(town))}`;
