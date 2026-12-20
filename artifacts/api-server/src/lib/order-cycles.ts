import { asc, count, eq, inArray, isNull, max, sql } from "drizzle-orm";
import type { NodePgTransaction } from "drizzle-orm/node-postgres";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "@workspace/db/schema";
import { suknaOrderCycles, suknaOrderItems, suknaOrders } from "@workspace/db";
import type { CycleSnapshotOrder } from "./order-cycle-utils.mjs";

export {
  buildCycleArchiveCsv,
  cycleSnapshotToken,
  formatDisplayOrderCode,
  getAmmanMonthRange,
  parseDisplayOrderCode,
  storeReportBeforeCycleCommit,
} from "./order-cycle-utils.mjs";

export type SuknaTransaction = NodePgTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

const CYCLE_LOCK_KEY = 73194821;

export async function lockOrderCycle(tx: SuknaTransaction): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(${CYCLE_LOCK_KEY})`);
}

export async function ensureActiveOrderCycle(
  tx: SuknaTransaction,
  now = new Date(),
): Promise<typeof suknaOrderCycles.$inferSelect> {
  let [cycle] = await tx.select().from(suknaOrderCycles)
    .where(eq(suknaOrderCycles.active, true))
    .for("update")
    .limit(1);

  if (!cycle) {
    [cycle] = await tx.insert(suknaOrderCycles).values({
      active: true,
      nextOrderNumber: 1,
      startedAt: now,
      archivedAt: null,
    }).returning();
  }

  const [legacyOrders] = await tx.select({ total: count() })
    .from(suknaOrders)
    .where(isNull(suknaOrders.cycleId));

  if (legacyOrders.total > 0) {
    await tx.execute(sql`
      WITH numbered AS (
        SELECT id, row_number() OVER (ORDER BY created_at ASC, id ASC)::integer AS sequence
        FROM sukna_orders
        WHERE cycle_id IS NULL
      )
      UPDATE sukna_orders AS orders
      SET cycle_id = ${cycle.id}, display_number = numbered.sequence
      FROM numbered
      WHERE orders.id = numbered.id
    `);
    const [highest] = await tx.select({ value: max(suknaOrders.displayNumber) })
      .from(suknaOrders)
      .where(eq(suknaOrders.cycleId, cycle.id));
    const nextNumber = Number(highest.value ?? 0) + 1;
    [cycle] = await tx.update(suknaOrderCycles)
      .set({ nextOrderNumber: Math.max(cycle.nextOrderNumber, nextNumber) })
      .where(eq(suknaOrderCycles.id, cycle.id))
      .returning();
  }

  return cycle;
}

export async function allocateDisplayOrderNumber(
  tx: SuknaTransaction,
  now = new Date(),
): Promise<{ cycleId: string; displayNumber: number }> {
  await lockOrderCycle(tx);
  const cycle = await ensureActiveOrderCycle(tx, now);
  const displayNumber = cycle.nextOrderNumber;
  await tx.update(suknaOrderCycles)
    .set({ nextOrderNumber: displayNumber + 1 })
    .where(eq(suknaOrderCycles.id, cycle.id));
  return { cycleId: cycle.id, displayNumber };
}

export async function loadCycleOrders(
  tx: SuknaTransaction,
  cycleId: string,
): Promise<CycleSnapshotOrder[]> {
  const orders = await tx.select().from(suknaOrders)
    .where(eq(suknaOrders.cycleId, cycleId))
    .orderBy(asc(suknaOrders.createdAt), asc(suknaOrders.id))
    .limit(5001);
  return orders.map((order) => ({
    id: order.id,
    displayNumber: order.displayNumber,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    stage: order.stage,
    grandTotalJod: order.grandTotalJod,
    fullName: order.fullName,
    phone: order.phone,
    paymentMethod: order.paymentMethod,
    cliqReference: order.cliqReference,
    notes: order.notes,
    roomDimensions: order.roomDimensions,
    roomPhotoPath: order.roomPhotoPath,
    items: [],
  }));
}

export async function appendCycleOrderItems(
  tx: SuknaTransaction,
  orders: CycleSnapshotOrder[],
): Promise<CycleSnapshotOrder[]> {
  if (!orders.length) return orders;
  const ids = orders.map((order) => order.id);
  const items = await tx.select().from(suknaOrderItems).where(inArray(suknaOrderItems.orderId, ids));
  const byOrder = new Map<string, CycleSnapshotOrder["items"]>();
  for (const item of items) {
    byOrder.set(item.orderId, [
      ...(byOrder.get(item.orderId) ?? []),
      {
        productNameAr: item.productNameAr,
        colorNameAr: item.colorNameAr,
        handleColorNameAr: item.handleColorNameAr,
        handleColorHex: item.handleColorHex,
        dimensions: item.dimensions,
        roomDimensions: item.roomDimensions,
        roomPhotoPath: item.roomPhotoPath,
        quantity: item.quantity,
        priceJod: item.priceJod,
        woodTypeAr: item.woodTypeAr,
        thicknessMm: item.thicknessMm,
      },
    ]);
  }
  return orders.map((order) => ({ ...order, items: byOrder.get(order.id) ?? [] }));
}

export async function readCycleSnapshot(
  tx: SuknaTransaction,
  cycleId: string,
): Promise<CycleSnapshotOrder[]> {
  const orders = await loadCycleOrders(tx, cycleId);
  if (orders.length > 5000) throw new Error("cycle report order limit exceeded");
  return appendCycleOrderItems(tx, orders);
}

