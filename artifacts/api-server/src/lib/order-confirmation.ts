import type { suknaOrderItems, suknaOrders } from "@workspace/db";
import { formatDisplayOrderCode } from "./order-cycle-utils.mjs";

export function mapOrderConfirmation(
  order: typeof suknaOrders.$inferSelect,
  lineItems: Array<typeof suknaOrderItems.$inferSelect>,
  mapImageUrl: (path: string | null | undefined) => string | null,
) {
  return {
    orderId: formatDisplayOrderCode(order.displayNumber, order.id),
    status: order.stage,
    fullName: order.fullName,
    phone: order.phone,
    paymentMethod: order.paymentMethod,
    cliqReference: order.cliqReference,
    notes: order.notes,
    grandTotalJod: Number(order.grandTotalJod),
    createdAt: order.createdAt.toISOString(),
    items: lineItems.map((item) => ({
      productNameAr: item.productNameAr,
      colorNameAr: item.colorNameAr,
      colorHex: item.colorHex,
      handleColorNameAr: item.handleColorNameAr ?? null,
      handleColorHex: item.handleColorHex ?? null,
      suggestedFinishId: item.suggestedFinishId ?? null,
      suggestedFinishNameAr: item.suggestedFinishNameAr ?? null,
      suggestedFinishHex: item.suggestedFinishHex ?? null,
      dimensions: item.dimensions,
      notes: item.notes,
      woodTypeAr: item.woodTypeAr,
      thicknessMm: 18,
      priceJod: Number(item.priceJod),
      quantity: item.quantity,
      imageUrl: mapImageUrl(item.imageUrl),
    })),
  };
}
