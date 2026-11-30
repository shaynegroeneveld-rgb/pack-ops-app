import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
const source = stripTypeScriptTypes(readFileSync('src/services/materials/assembly-from-actuals.ts','utf8'));
const {buildPartAssemblyMaterials: build} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const row = {kind:'used',catalogItemId:'a',quantity:1.25,materialUnit:'M',materialName:'Wire'};
assert.deepEqual(build([row,{...row,quantity:2.5},{...row,kind:'needed',quantity:20}]),[{id:'a',name:'Wire',unit:'m',quantity:3.75}]);
assert.throws(()=>build([{...row,quantity:-1}]));
assert.throws(()=>build([row,{...row,materialUnit:'each'}]));
assert.deepEqual(build([{...row,quantity:0}]),[]);
const db = new PGlite();
const org='00000000-0000-0000-0000-000000000001';
const job='00000000-0000-0000-0000-000000000002';
const item='00000000-0000-0000-0000-000000000003';
const assembly='00000000-0000-0000-0000-000000000004';
try {
 await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE FUNCTION fn_current_org_id() RETURNS uuid LANGUAGE sql AS $$SELECT '${org}'::uuid$$;
 CREATE FUNCTION fn_current_user_id() RETURNS uuid LANGUAGE sql AS $$SELECT '${org}'::uuid$$;
 CREATE FUNCTION fn_current_role() RETURNS text LANGUAGE sql AS $$SELECT 'owner'::text$$;
 CREATE TABLE jobs(id uuid,org_id uuid,deleted_at timestamptz);
 CREATE TABLE catalog_items(id uuid,org_id uuid,unit text,is_active boolean,deleted_at timestamptz);
 CREATE TABLE job_materials(id uuid DEFAULT gen_random_uuid(),org_id uuid,job_id uuid,catalog_item_id uuid,kind text,quantity numeric(12,2),section_name text,unit_snapshot text,deleted_at timestamptz);
 CREATE TABLE assemblies(id uuid PRIMARY KEY,org_id uuid,name text,description text,default_labor_hours numeric,is_active boolean,created_by uuid,updated_by uuid,deleted_at timestamptz);
 CREATE TABLE assembly_items(org_id uuid,assembly_id uuid REFERENCES assemblies(id),catalog_item_id uuid,quantity numeric CHECK(quantity>0),sort_order integer,created_by uuid,updated_by uuid);
 INSERT INTO jobs VALUES('${job}','${org}',null);
 INSERT INTO catalog_items VALUES('${item}','${org}','m',true,null);
 INSERT INTO job_materials(org_id,job_id,catalog_item_id,kind,quantity,section_name) VALUES
 ('${org}','${job}','${item}','used',1.25,'Rough in'),('${org}','${job}','${item}','used',2.50,'Rough in'),
 ('${org}','${job}','${item}','needed',50,'Rough in'),('${org}','${job}','${item}','used',8,'Other');`);
 await db.exec(readFileSync('supabase/migrations/0081_assembly_from_actual_part.sql','utf8'));
 const save=(id=assembly,qty=3.75,jobId=job)=>db.query('SELECT fn_create_assembly_from_actual_part($1,$2,$3,$4,$5)',[id,jobId,'Rough in','Rough-in kit',JSON.stringify([{id:item,quantity:qty,unit:'m'}])]);
 await assert.rejects(save(assembly,99),/differ/);
 assert.equal((await db.query('SELECT * FROM assemblies')).rows.length,0);
 await assert.rejects(save(assembly,3.75,org),/not available/);
 await save(); await save();
 assert.equal((await db.query('SELECT * FROM assemblies')).rows.length,1);
 assert.equal((await db.query('SELECT * FROM assembly_items')).rows.length,1);
 assert.equal(Number((await db.query('SELECT quantity FROM assembly_items')).rows[0].quantity),3.75);
 assert.equal((await db.query('SELECT * FROM job_materials')).rows.length,4);
 assert.equal(Number((await db.query('SELECT default_labor_hours FROM assemblies')).rows[0].default_labor_hours),0);
 await db.exec(`UPDATE catalog_items SET is_active=false`);
 await assert.rejects(save(job),/inactive/);
 await db.exec(`CREATE OR REPLACE FUNCTION fn_current_role() RETURNS text LANGUAGE sql AS $$SELECT 'field'::text$$`);
 await assert.rejects(save(job),/owner or office/);
 console.log('PASS: quantity aggregation, filtering, unit validation, stale preview, job scope, idempotency, source preservation, inactive materials and permissions');
} finally {await db.close();}
