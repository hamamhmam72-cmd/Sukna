import type { ProductCategory } from '@workspace/api-client-react';

export type ProductImagePreset = {
  labelAr: string;
  category: ProductCategory;
  path: string;
  sourceLabel: string;
};

export const PRODUCT_IMAGE_PRESETS: ProductImagePreset[] = [
  { labelAr: 'لوح سرير برفوف مدمجة', category: 'beds', path: '/assets/preset-bed-headboard.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
  { labelAr: 'تفصيل زاوية السرير', category: 'beds', path: '/assets/preset-bed-frame.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
  { labelAr: 'خزانة مدخل مع مرآة', category: 'shoe-cabinets', path: '/assets/preset-entry-cabinet.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
  { labelAr: 'خزانة أحذية مغلقة', category: 'shoe-cabinets', path: '/assets/preset-shoe-cabinet.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
  { labelAr: 'خزانة أحذية مفتوحة', category: 'shoe-cabinets', path: '/assets/preset-open-shoe-cabinet.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
  { labelAr: 'خزانة بأيدي أسود مطفي', category: 'shoe-cabinets', path: '/assets/shoe-cabinet-handles-black.webp', sourceLabel: 'صورة معدّلة من صورة مرفقة' },
  { labelAr: 'خزانة بأيدي فضي', category: 'shoe-cabinets', path: '/assets/shoe-cabinet-handles-silver.webp', sourceLabel: 'صورة معدّلة من صورة مرفقة' },
  { labelAr: 'خزانة بأيدي برونزي', category: 'shoe-cabinets', path: '/assets/shoe-cabinet-handles-bronze.webp', sourceLabel: 'صورة معدّلة من صورة مرفقة' },
  { labelAr: 'رفوف عرض بيضاء', category: 'shelves', path: '/assets/preset-display-shelf.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
  { labelAr: 'رفوف عرض منسقة', category: 'shelves', path: '/assets/preset-styled-shelf.webp', sourceLabel: 'صورة مرفقة من صاحب المتجر' },
];
