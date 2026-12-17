import type { suknaOrderItems, suknaOrders } from "@workspace/db";
import { formatDisplayOrderCode } from "./order-cycle-utils.mjs";

export function mapOrderConfirmation(
  order: typeof suknaOrders.$inferSelect,
  lineItems: Array<typeof suknaOrderItems.$inferSelect>,
  mapImageUrl: (path: string | null | undefined) => string | null,
  mapRoomPhotoUrl: (path: string | null | undefined) => string | null = () => null,
) {
  return {
    orderId: formatDisplayOrderCode(order.displayNumber, order.id),
    status: order.stage,
    fullName: order.fullName,
    phone: order.phone,
    paymentMethod: order.paymentMethod,
    cliqReference: order.cliqReference,
    roomDimensions: order.roomDimensions ?? null,
    roomPhotoUrl: mapRoomPhotoUrl(order.roomPhotoPath),
    notes: order.notes,
    grandTotalJod: Number(order.grandTotalJod),
    createdAt: order.createdAt.toISOString(),
    items: lineItems.map((item) => ({
      productNameAr: item.productNameAr,
      colorNameAr: item.colorNameAr,
      colorHex: item.colorHex,
      handleColorNameAr: item.handleColorNameAr ?? null,
      handleColorHex: item.handleColorHex ?? null,
      dimensions: item.dimensions,
      roomDimensions: item.roomDimensions ?? null,
      roomPhotoUrl: mapRoomPhotoUrl(item.roomPhotoPath),
      notes: item.notes,
      woodTypeAr: item.woodTypeAr,
      thicknessMm: item.thicknessMm,
      priceJod: Number(item.priceJod),
      quantity: item.quantity,
      imageUrl: mapImageUrl(item.imageUrl),
    })),
  };
}
