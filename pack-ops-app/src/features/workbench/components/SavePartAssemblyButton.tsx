import {useRef, useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import type {JobMaterialView} from '@/domain/jobs/types';
import {getSupabaseClient} from '@/data/supabase/client';
import {buildPartAssemblyMaterials} from '@/services/materials/assembly-from-actuals';
import {Button, Modal} from '@/ui';

export function SavePartAssemblyButton({jobId, partName, materials}: {jobId: string; partName: string; materials: JobMaterialView[]}) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState<{id: string; name: string; items: ReturnType<typeof buildPartAssemblyMaterials>} | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const open = () => {
    setError(''); setSuccess('');
    try {
      const items = buildPartAssemblyMaterials(materials);
      if (!items.length) throw new Error('Add some materials used to this part first.');
      setDraft({id: crypto.randomUUID(), name: partName === 'General' ? 'New assembly' : partName, items});
    } catch (e) {setError(e instanceof Error ? e.message : 'Could not prepare assembly.');}
  };
  const save = async () => {
    if (!draft || running.current || !draft.name.trim()) return;
    if (!navigator.onLine) {setError('Go online and sync this job before saving an assembly.'); return;}
    running.current = true; setBusy(true); setError('');
    try {
      const {error: failure} = await getSupabaseClient(import.meta.env).rpc('fn_create_assembly_from_actual_part', {
        p_assembly_id: draft.id, p_job_id: jobId, p_part_name: partName, p_name: draft.name.trim(),
        p_expected_items: draft.items.map(({id, quantity, unit}) => ({id, quantity, unit})),
      });
      if (failure) throw failure;
      setSuccess(`“${draft.name.trim()}” saved to Assemblies.`); setDraft(null);
      await Promise.all([cache.invalidateQueries({queryKey: ['materials', 'assemblies']}), cache.invalidateQueries({queryKey: ['workbench', 'job-workspace']})]);
    } catch (e) {
      setError(e && typeof e === 'object' && 'message' in e ? String(e.message) : 'Could not save assembly. Please retry.');
    } finally {running.current = false; setBusy(false);}
  };
  return <>
    <Button variant="secondary" onClick={open}>Save as assembly</Button>
    {success && <span role="status">{success}</span>}
    {!draft && error && <span role="alert">{error}</span>}
    <Modal open={Boolean(draft)} title="Save materials as an assembly" onClose={() => {if (!busy) {setDraft(null); setError('');}}}
      footer={<Button disabled={!draft?.name.trim() || busy} loading={busy} onClick={() => void save()}>Save assembly</Button>}>
      {draft && <div style={{display: 'grid', gap: '12px'}}>
        <p>Copies the materials used in <strong>{partName}</strong>. Repeated materials are combined. Your job stays unchanged.</p>
        <label style={{display: 'grid', gap: '6px'}}>Assembly name<input value={draft.name} maxLength={160} disabled={busy} onChange={event => setDraft({...draft, name: event.target.value})}/></label>
        <p>One assembly will contain these quantities. No labour is included.</p>
        <ul>{draft.items.map(item => <li key={item.id}>{item.name} — {item.quantity} {item.unit}</li>)}</ul>
        <small>You can edit the saved assembly in Materials → Assemblies. It uses catalog prices when reused.</small>
        {error && <p role="alert">{error} Close and reopen this preview if the job materials have changed.</p>}
      </div>}
    </Modal>
  </>;
}
