import type { Data } from "./compare";
export async function loadSources(
  role: string,
  org: string,
  request: (org: string) => Promise<{ data: unknown; error: unknown }>,
) {
  if (!org || role !== "owner") throw Error("Restricted");
  const { data, error } = await request(org);
  const source = data as Data & { links?: Record<string, string> };
  if (error || !source?.docs?.length || !source?.used?.length)
    throw Error("Restricted");
  return {
    ...source,
    catalog: source.catalog.map((row) => ({
      ...row,
      mapped: source.links?.[row.id] ?? null,
    })),
  };
}
