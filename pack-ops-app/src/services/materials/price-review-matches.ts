import {catalogSearchScore, normalizeMaterialSearch, type MaterialSearchItem} from './material-search';
export function reviewUnitsMatch(a: string, b: string): boolean {
  const normalize = (s: string) => s.trim().toLowerCase() === 'ea' ? 'each' : s.trim().toLowerCase();
  return normalize(a) === normalize(b);
}
// Suggestions only: selecting a candidate never applies its price automatically.
export function suggestPriceReviewMaterials<T extends MaterialSearchItem & {id: string; unit: string; isActive: boolean}>(items: T[], sku: string, description: string, unit: string): T[] {
  const words = [...new Set(normalizeMaterialSearch(description).split(' ').filter(w => w.length > 2 && !/\d/.test(w)))];
  const normalizedSupplier = normalizeMaterialSearch(sku + ' ' + description);
  const cable = normalizedSupplier.match(/\b[2-9]c(?:30|28|26|24|22|20|18|16|14|12|10|8|6|4|3|2|1)\b/)?.[0];
  const family = normalizedSupplier.match(/\b(?:nmd|teck|acwu|lvt)\b/)?.[0];
  return items.filter(i => i.isActive).map(item => {
    const exact = catalogSearchScore(item, sku);
    const descriptionScore = catalogSearchScore(item, description);
    const overlap = words.filter(word => catalogSearchScore(item, word) > 0).length;
    const cableScore = cable && family ? catalogSearchScore(item, `${family} ${cable}`) : 0;
    const score = Math.max(exact, descriptionScore, cableScore, overlap >= 2 ? overlap * 30 : 0);
    return {item, score: score > 0 ? score + (reviewUnitsMatch(item.unit, unit) ? 10 : 0) : 0};
  }).filter(r => r.score > 0).sort((a,b) => b.score-a.score).slice(0,5).map(r=>r.item);
}
