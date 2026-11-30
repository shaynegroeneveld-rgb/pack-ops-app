import type {JobMaterialView} from '@/domain/jobs/types';

export function buildPartAssemblyMaterials(materials: JobMaterialView[]) {
  const grouped = new Map<string, {id: string; name: string; unit: string; quantity: number}>();
  for (const material of materials) {
    if (material.deletedAt || material.kind !== 'used' || material.quantity === 0) continue;
    if (!material.catalogItemId || !Number.isFinite(material.quantity) || material.quantity < 0) {
      throw new Error('Fix materials with a missing catalog item or invalid quantity before saving this assembly.');
    }
    const unit = material.materialUnit.trim().toLowerCase();
    const previous = grouped.get(material.catalogItemId);
    if (previous && previous.unit !== unit) throw new Error('The same material has different units. Correct its units before saving this assembly.');
    grouped.set(material.catalogItemId, {id: material.catalogItemId, name: material.displayName || material.materialName,
      unit, quantity: Math.round(((previous?.quantity ?? 0) + material.quantity) * 100) / 100});
  }
  return [...grouped.values()].sort((a, b) => a.id.localeCompare(b.id));
}
