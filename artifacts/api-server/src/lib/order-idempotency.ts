export type OrderInsertError = { code?: string; message?: string };

export type IdempotentOrderResult<T> =
  | { value: T; replayed: boolean }
  | { error: OrderInsertError };

export async function recoverOrderConfirmation<T>(
  findExisting: () => Promise<T | null>,
): Promise<{ confirmation: T | null }> {
  return { confirmation: await findExisting() };
}

/**
 * Reuses an existing order for a checkout attempt and resolves simultaneous
 * inserts through the database's unique constraint.
 */
export async function createOrRecoverOrder<T>(
  findExisting: () => Promise<T | null>,
  insert: () => Promise<{ value: T; error: OrderInsertError | null }>,
): Promise<IdempotentOrderResult<T>> {
  const existing = await findExisting();
  if (existing !== null) return { value: existing, replayed: true };

  const result = await insert();
  if (!result.error) return { value: result.value, replayed: false };

  if (result.error.code === "23505") {
    const racedOrder = await findExisting();
    if (racedOrder !== null) return { value: racedOrder, replayed: true };
  }

  return { error: result.error };
}
