import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/data/supabase/types";
import type { RepositoryContext } from "@/data/repositories/contracts";

export async function updateInvoiceNumber(
  client: SupabaseClient<Database>,
  context: RepositoryContext,
  invoiceId: string,
  previousNumber: string,
  input: string,
): Promise<string> {
  const number = input.trim();
  if (!number) throw new Error("Enter an invoice number.");
  if (number === previousNumber) throw new Error("Enter a different invoice number.");

  const { data, error } = await client
    .from("invoices")
    .update({ number, updated_by: context.actorUserId })
    .eq("org_id", context.orgId)
    .eq("id", invoiceId)
    .eq("number", previousNumber)
    .is("deleted_at", null)
    .select("number")
    .maybeSingle();

  if (error?.code === "23505") throw new Error("That invoice number is already in use.");
  if (error) throw new Error(`Could not update invoice number: ${error.message}`);
  if (!data) throw new Error("Invoice changed or is no longer available. Refresh and try again.");
  return data.number;
}
