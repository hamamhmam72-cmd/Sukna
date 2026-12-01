import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { ClearanceCheck } from '@/components/clearance-check';
import { DimensionFields, isValidDimensionsCm, RoomSpacePreview, type DimensionsCm } from '@/components/dimension-tools';
import { RoomCameraCapture } from '@/components/room-camera-capture';
import { buildProductionSheetHtml, downloadOrderPdf } from '@/lib/order-pdf';
import { MAX_PRODUCT_IMAGE_SOURCE_BYTES, MAX_PRODUCT_IMAGE_UPLOAD_BYTES, optimizeProductImage, validateProductImage } from '@/lib/product-image';
import { isSafeRoomThumbnail, safeTemporaryRoomPhotoUrl } from '@/lib/room-photo';
import { clearProductSpaceThumbnails, readProductSpaceTest, saveProductSpaceTest } from '@/lib/room-space-preferences';
import { DEFAULT_WHATSAPP_PHONE, formatOrderWhatsAppMessage, whatsappUrl } from '@/lib/order-whatsapp';
import { FINISHES, readShowroomPreferences, saveShowroomDimensions, saveShowroomFinish } from '@/components/showroom/palette';
import { Link, Route, Switch, Router as WouterRouter, useLocation } from 'wouter';
import {
  ArrowLeft, Armchair, Check, FileDown, ImagePlus, LoaderCircle, LockKeyhole, Menu, MessageCircle,
  Minus, Plus, Ruler, Search, ShoppingBag, Sparkles, Trash2, Upload, X,
} from 'lucide-react';
import {
  getGetAdminDashboardQueryKey, getGetAdminSettingsQueryKey, getGetCurrentOrderCycleQueryKey, getGetProductQueryKey,
  getGetPublicConfigQueryKey, getGetShowroomSummaryQueryKey, getHealthCheckQueryKey,
  getListAdminOrderArchivesQueryKey, getListAdminOrdersQueryKey, getListAdminProductsQueryKey, getListProductsQueryKey,
  useCreateOrder, useCreateProduct, useCreateUploadUrl, useDeleteProduct, useRecoverOrder,
  useArchiveOrderCycle, useGetCurrentOrderCycle, useListAdminOrderArchives, usePreviewOrderCycleArchive,
  useTransferApprovedCatalog,
  useGetAdminDashboard, useGetAdminSettings, useGetOrderTracking, useGetProduct,
  useGetPublicConfig, useGetShowroomSummary, useHealthCheck, useListAdminOrders,
  useListAdminProducts, useListProducts, useUpdateAdminSettings, useUpdateOrderStage,
  useUpdateProduct,
} from '@workspace/api-client-react';
import type {
  AdminOrder, OrderConfirmation, OrderInput, OrderItemInput, OrderStage, Product,
  OrderCycleArchivePreview, ProductCategory, ProductInput, ShopSettingsInput, UploadInput,
} from '@workspace/api-client-react';

const queryClient = new QueryClient();
const ASSET = `${import.meta.env.BASE_URL}assets/`;
const categories: { id: ProductCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'كل القطع' }, { id: 'beds', label: 'تخوت' }, { id: 'desks', label: 'مكاتب' },
  { id: 'bedroom-sets', label: 'غرف نوم' }, { id: 'wardrobes', label: 'خزائن' },
  { id: 'shoe-cabinets', label: 'خزائن أحذية' }, { id: 'shelves', label: 'رفوف عرض' },
];
const stages: { id: OrderStage; label: string }[] = [
  { id: 'received', label: 'تم استلام الطلب' }, { id: 'design', label: 'مراجعة القياسات والتصميم' },
  { id: 'carpentry', label: 'مرحلة القص والنجارة' }, { id: 'finishing', label: 'الدهان والتشطيب' },
  { id: 'ready', label: 'جاهز للتوصيل والتركيب' }, { id: 'delivered', label: 'تم التسليم' },
];
type CartItem = OrderItemInput & {
  key: string;
  nameAr: string;
  price: number;
  image: string | null;
  woodTypeAr: string;
  roomPhotoThumbnail?: string | null;
};
type RoomData = DimensionsCm & { photoPath?: string; thumbnailDataUrl?: string | null };
type OrderConfirmationView = OrderConfirmation & { roomPhotoThumbnail?: string | null };
const money = (amount: number) => `${amount.toFixed(2)} د.أ`;
const discountedPrice = (product: Pick<Product, 'basePriceJod' | 'discountPercent'>) =>
  Math.round(product.basePriceJod * (1 - (product.discountPercent ?? 0) / 100) * 100) / 100;
const isValidFullName = (value: string) => value.trim().split(/\s+/).filter(Boolean).length >= 3;
const isValidPhone = (value: string) => /^\+?[0-9][0-9 ()-]{7,18}$/.test(value.trim());
const sameOriginImageUrl = (image: string | null) => {
  if (!image) return null;
  try {
    const url = new URL(image, window.location.origin);
    return url.origin === window.location.origin ? url.href : null;
  } catch {
    return null;
  }
};
function readStoredRoomData(): RoomData | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('sukna-room') || 'null');
    if (!value || typeof value !== 'object' || !isValidDimensionsCm(value as RoomData, 5000, 1000)) return null;
    const room = value as RoomData;
    return {
      ...room,
      ...(typeof room.photoPath === 'string' && /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(room.photoPath)
        ? { photoPath: room.photoPath }
        : { photoPath: undefined }),
      thumbnailDataUrl: isSafeRoomThumbnail(room.thumbnailDataUrl) ? room.thumbnailDataUrl : null,
    };
  } catch {
    return null;
  }
}
function clearStoredRoomThumbnails(): void {
  try {
    const room = readStoredRoomData();
    if (room) {
      room.thumbnailDataUrl = null;
      localStorage.setItem('sukna-room', JSON.stringify(room));
    }
  } catch {
    // Optional local thumbnail cleanup must not block checkout.
  }
  clearProductSpaceThumbnails();
}
function readRoomThumbnailForConfirmation(): string | null {
  const globalThumbnail = readStoredRoomData()?.thumbnailDataUrl;
  if (globalThumbnail) return globalThumbnail;
  return readCartItemsFromStorage().find((item) => item.roomPhotoThumbnail)?.roomPhotoThumbnail ?? null;
}
function readCartItemsFromStorage(): CartItem[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem('sukna-cart') || '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter((value): value is CartItem => {
      if (!value || typeof value !== 'object') return false;
      const item = value as Partial<CartItem>;
      return typeof item.key === 'string' && item.key.length <= 200 &&
        typeof item.productId === 'string' && item.productId.length <= 120 &&
        typeof item.nameAr === 'string' && typeof item.colorNameAr === 'string' &&
        Boolean(item.dimensions && isValidDimensionsCm(item.dimensions)) &&
        (!item.roomDimensions || isValidDimensionsCm(item.roomDimensions, 5000, 1000)) &&
        (!item.roomPhotoPath || (typeof item.roomPhotoPath === 'string' && /^\/objects\/uploads\/[0-9a-f-]{36}$/i.test(item.roomPhotoPath))) &&
        (!item.roomPhotoThumbnail || isSafeRoomThumbnail(item.roomPhotoThumbnail)) &&
        Number.isInteger(item.quantity) && Number(item.quantity) >= 1 && Number(item.quantity) <= 10;
    });
  } catch {
    return [];
  }
}
function getProductDimensionDefaults(product: Product): DimensionsCm {
  const saved = readShowroomPreferences(product.id).dimensions;
  if (saved && isValidDimensionsCm(saved)) return saved;
  const values = product.standardDimensions.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number) ?? [];
  const candidate = {
    lengthCm: values[0] ?? 200,
    widthCm: values[1] ?? 120,
    heightCm: values[2] ?? 80,
  };
  return isValidDimensionsCm(candidate) ? candidate : { lengthCm: 200, widthCm: 120, heightCm: 80 };
}
const CHECKOUT_ATTEMPT_STORAGE_KEY = 'sukna-checkout-attempt';
type CheckoutAttempt = { key: string; fingerprint: string | null };
function loadCheckoutAttemptKey(): string | null {
  try {
    const key = localStorage.getItem(CHECKOUT_ATTEMPT_STORAGE_KEY);
    return key && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key) ? key : null;
  } catch {
    return null;
  }
}
async function getCheckoutAttemptKey(
  payload: Omit<OrderInput, 'checkoutAttemptKey'>,
  receipt: File | null,
  currentAttempt: { current: CheckoutAttempt | null },
): Promise<string> {
  const fingerprintInput = JSON.stringify({
    ...payload,
    receiptPath: null,
    receiptFile: receipt ? [receipt.name, receipt.size, receipt.type, receipt.lastModified] : null,
  });
  const fingerprintBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintInput));
  const fingerprint = Array.from(new Uint8Array(fingerprintBytes), byte => byte.toString(16).padStart(2, '0')).join('');
  if (currentAttempt.current?.fingerprint === fingerprint) return currentAttempt.current.key;
  if (currentAttempt.current?.fingerprint === null) {
    currentAttempt.current.fingerprint = fingerprint;
    return currentAttempt.current.key;
  }
  const key = crypto.randomUUID();
  try { localStorage.setItem(CHECKOUT_ATTEMPT_STORAGE_KEY, key); } catch { /* Storage may be unavailable in restricted browsers. */ }
  currentAttempt.current = { key, fingerprint };
  return key;
}
function clearCheckoutAttemptKey(currentAttempt: { current: CheckoutAttempt | null }) {
  currentAttempt.current = null;
  try { localStorage.removeItem(CHECKOUT_ATTEMPT_STORAGE_KEY); } catch { /* Storage may be unavailable in restricted browsers. */ }
}
const safeFile = (file: File, purpose: UploadInput['purpose']) =>
  file.size > 0 && file.size <= (purpose === 'product-image' ? MAX_PRODUCT_IMAGE_SOURCE_BYTES : 10 * 1024 * 1024) &&
  (purpose === 'receipt'
    ? /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)
     : purpose === 'room-photo' ? /^(image\/(jpeg|png|webp)|video\/(mp4|quicktime|webm))$/.test(file.type) : /^image\/(jpeg|png|webp)$/.test(file.type));

function uploadApiErrorMessage(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const data = (error as { data?: unknown }).data;
  if (data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string') {
    return (data as { error: string }).error;
  }
  const message = (error as { message?: unknown }).message;
  if (typeof message === 'string' && message.startsWith('HTTP ')) {
    const separator = message.indexOf(': ');
    return separator >= 0 ? message.slice(separator + 2) : null;
  }
  return null;
}

function productUploadErrorMessage(error: unknown): string {
  const apiMessage = uploadApiErrorMessage(error);
  if (apiMessage) return apiMessage;
  if (error instanceof Error && /[\u0600-\u06FF]/.test(error.message)) return error.message;
  return 'تعذر رفع الصور. أعد تسجيل الدخول إلى الإدارة وتحقق من اتصال التخزين ثم حاول مجدداً.';
}

function AppShell({ children }: { children: ReactNode }) {
  const { data: config } = useGetPublicConfig({ query: { refetchInterval: 30000, refetchOnWindowFocus: true } });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  useEffect(() => {
    const update = () => {
      try { setCartCount((JSON.parse(localStorage.getItem('sukna-cart') || '[]') as CartItem[]).reduce((sum, item) => sum + item.quantity, 0)); }
      catch { setCartCount(0); }
    };
    update();
    window.addEventListener('storage', update);
    window.addEventListener('sukna-cart-change', update);
    return () => { window.removeEventListener('storage', update); window.removeEventListener('sukna-cart-change', update); };
  }, []);
  return <div dir="rtl" className="min-h-[100dvh] bg-background text-foreground">
    <div className="bg-[#203b5e] px-4 py-2 text-center text-xs text-[#f4dfbe] arabic">تفصيل محلي، مصنوع ليبقى — عمّان، الأردن</div>
    <header className="sticky top-0 z-40 border-b border-[#ded4c3] bg-[#f8f4eb]/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-5 px-4 py-3 md:px-8">
        <Link href="/" aria-label="سكنى هوم - الرئيسية" className="flex shrink-0 items-center">
          <img src={`${ASSET}sukna-logo.webp`} alt="سكنى هوم" className="h-12 w-12 rounded-full object-cover" />
          <span className="mr-2 leading-tight"><b className="block text-[15px] tracking-wide text-[#203b5e]">SUKNA HOME</b><small className="arabic text-[11px] text-[#766b5c]">نجارة على مقاس بيتك</small></span>
        </Link>
        <nav className="hidden items-center gap-7 text-sm md:flex" aria-label="التنقل الرئيسي">
          <Link href="/#showroom" className="hover:text-[#b7864a]">المعرض</Link>
          <Link href="/room-planner" className="hover:text-[#b7864a]">خطط مساحتك</Link>
          <Link href="/track-order" className="hover:text-[#b7864a]">تتبّع طلبك</Link>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/cart" className="relative flex h-11 items-center gap-2 rounded-full border border-[#d8cbb7] px-4 text-sm hover:bg-[#eee4d4]" aria-label={`السلة، ${cartCount} قطع`}>
            <ShoppingBag size={17} /><span className="hidden sm:inline">السلة</span>{cartCount > 0 && <span className="rounded-full bg-[#c09258] px-2 py-0.5 text-xs text-white">{cartCount}</span>}
          </Link>
          <button className="rounded-full p-3 md:hidden" aria-label={mobileOpen ? 'إغلاق القائمة' : 'فتح القائمة'} aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}><Menu size={20} /></button>
        </div>
      </div>
      {mobileOpen && <nav className="grid gap-1 border-t border-[#ded4c3] px-5 py-3 md:hidden" aria-label="التنقل">
        {[['/', 'الرئيسية'], ['/#showroom', 'المعرض'], ['/room-planner', 'خطط مساحتك'], ['/track-order', 'تتبّع طلبك']].map(([href, label]) => <Link key={href} href={href} onClick={() => setMobileOpen(false)} className="rounded-lg px-3 py-3 hover:bg-[#eee4d4]">{label}</Link>)}
      </nav>}
      <nav className="border-t border-[#e7dfd2] bg-[#f8f4eb] px-4 py-2" aria-label="تصفح الأقسام">
        <div className="mx-auto flex max-w-[1440px] gap-2 overflow-x-auto pb-1 md:justify-center">
          {categories.map((item) => <Link key={item.id} href={`/?category=${item.id}#showroom`} onClick={() => window.dispatchEvent(new CustomEvent('sukna-category-change', { detail: item.id }))} className="arabic shrink-0 rounded-full border border-[#d9cfbf] bg-white/70 px-4 py-2 text-xs text-[#46566a] shadow-sm transition-all hover:-translate-y-px hover:border-[#203b5e] hover:bg-white hover:shadow-md active:translate-y-0 focus-visible:outline">{item.label}</Link>)}
        </div>
      </nav>
    </header>
    {config?.setupMessage && <div role="status" data-testid="setup-notice" className="arabic border-b border-[#d8cbb7] bg-[#f3dfba] px-5 py-3 text-center text-sm leading-7 text-[#49351d]">{config.setupMessage}</div>}
    {children}
    <Footer whatsappPhone={config?.whatsappPhone} />
    <WhatsApp />
  </div>;
}

function Footer({ whatsappPhone }: { whatsappPhone?: string }) {
  return <footer className="mt-20 bg-[#203b5e] text-[#f4eddf]">
    <div className="mx-auto grid max-w-[1440px] gap-8 px-5 py-12 md:grid-cols-[1.2fr_1fr_1fr] md:px-10">
      <div><p className="text-xl font-semibold tracking-widest">SUKNA HOME</p><p className="arabic mt-3 max-w-sm text-sm leading-7 text-[#d8d0c1]">أثاث يُفصّل على احتياجك، ويُصنع في ورشتنا بعناية.</p></div>
      <div className="arabic"><h2 className="font-semibold">نحن هنا لمساعدتك</h2><p className="mt-3 text-sm text-[#d8d0c1]">عمّان، الأردن</p>{whatsappPhone && <a data-testid="link-shop-phone" aria-label="اتصل بالمتجر" className="mt-2 inline-block text-sm text-[#e8bc7d] underline underline-offset-4" href={`tel:+${whatsappPhone}`}>+{whatsappPhone}</a>}</div>
      <div className="arabic"><h2 className="font-semibold">من الورشة إلى بيتك</h2><p className="mt-3 text-sm leading-7 text-[#d8d0c1]">كل قطعة تبدأ بفكرة، ثم قياس مضبوط، ثم يد حرفي تعرف الخشب.</p></div>
    </div>
      <div className="border-t border-white/15 px-5 py-4 text-center text-xs text-[#d8d0c1]">Developer: Hammam Alhawamdeh | 0781764789 | جميع الحقوق محفوظة © 2026</div>
  </footer>;
}

function WhatsApp() {
  const { data } = useGetPublicConfig({ query: { queryKey: getGetPublicConfigQueryKey() } });
  return <a href={whatsappUrl(data?.whatsappPhone, 'مرحباً سكنى هوم، أود الاستفسار عن تفصيل الأثاث.')} target="_blank" rel="noreferrer" aria-label="تواصل معنا عبر واتساب" className="fixed bottom-5 left-5 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition-transform hover:-translate-y-1 hover:bg-[#1fb95a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#203b5e] focus-visible:ring-offset-2"><MessageCircle size={24} /></a>;
}

function ProductCard({ product, onSelect }: { product: Product; onSelect: (p: Product) => void }) {
  const [selectedSwatch, setSelectedSwatch] = useState(product.swatches[0] ?? null);
  const image = product.imageUrl || product.images?.[0];
  const price = discountedPrice(product);
  const soldOut = !product.available || product.stockQuantity === 0;
  return <article className="group overflow-hidden rounded-[1.4rem] border border-[#e1d7c7] bg-[#fbf8f1] shadow-[0_2px_12px_rgba(43,51,62,.055)] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(43,51,62,.10)] active:translate-y-0" data-testid={`card-product-${product.id}`}>
    <button onClick={() => onSelect(product)} className="relative block aspect-square w-full overflow-hidden bg-white text-right" aria-label={`خصص ${product.nameAr}`}>
      {image ? <img src={image} alt={product.nameAr} loading="lazy" decoding="async" className="h-full w-full bg-white object-contain" /> : <div className="flex h-full flex-col items-center justify-center gap-4 bg-white p-8 text-[#203b5e]"><Armchair size={64} strokeWidth={1}/><span className="text-lg">{product.nameAr}</span><span className="text-xs">تفصيل محلي على مقاسك</span></div>}
       <span className="absolute right-4 top-4 rounded-full bg-[#f8f4eb]/90 px-3 py-1 text-xs text-[#203b5e]">{soldOut ? 'غير متاح حالياً' : product.featured ? 'اختيار الورشة' : 'تفصيل حسب الطلب'}</span>
    </button>
    <div className="p-5">
       <div className="flex items-start justify-between gap-4"><div><p className="arabic text-lg font-semibold">{product.nameAr}</p><p className="arabic mt-1 text-xs text-[#756b5e]">{product.standardDimensions} · {product.woodTypeAr}</p></div><div className="shrink-0 text-left">{(product.discountPercent ?? 0) > 0 && <p className="text-[11px] text-[#8c7761] line-through">{money(product.basePriceJod)}</p>}<p className="text-sm font-semibold text-[#203b5e]">{money(price)}</p>{(product.discountPercent ?? 0) > 0 && <p className="text-[10px] text-[#9a463b]">خصم {product.discountPercent}%</p>}</div></div>
      <p className="arabic mt-3 line-clamp-2 min-h-12 text-sm leading-6 text-[#6c665e]">{product.descriptionAr}</p>
      <div className="mt-4 flex items-center justify-between border-t border-[#e8dfd2] pt-4">
        <div className="flex -space-x-2 space-x-reverse" role="group" aria-label={`اختر لون ${product.nameAr}`}>{product.swatches.slice(0, 5).map(s => <button key={s.id} type="button" title={`${s.nameAr} — ${s.finish}`} aria-label={`عرض اللون ${s.nameAr}`} aria-pressed={selectedSwatch?.id === s.id} onClick={() => setSelectedSwatch(s)} className={`h-6 w-6 rounded-full border-2 border-[#fbf8f1] shadow-sm transition-all hover:scale-110 hover:shadow-md ${selectedSwatch?.id === s.id ? 'ring-2 ring-[#203b5e] ring-offset-1' : ''}`} style={{ background: s.hex }} />)}</div>
        <button onClick={() => onSelect(product)} className="arabic inline-flex items-center gap-2 rounded-full bg-[#203b5e] px-4 py-2.5 text-sm text-white hover:bg-[#2d5078]">خصص القطعة <ArrowLeft size={15} /></button>
      </div>
      {selectedSwatch && <div aria-live="polite" className="mt-3 flex items-center gap-2 rounded-lg border border-[#e8dfd2] bg-white/70 px-3 py-2 text-xs text-[#625c52]"><span className="h-4 w-4 shrink-0 rounded-full border border-black/10" style={{ background: selectedSwatch.hex }} /><b>{selectedSwatch.nameAr}</b><span className="mr-auto text-[10px]">تصور لوني تقريبي · ليس صورة للملمس</span></div>}
    </div>
  </article>;
}

function LoadingCards() {
  return <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[1,2,3].map(i => <div key={i} className="animate-pulse overflow-hidden rounded-3xl bg-[#e9e2d6]"><div className="aspect-square bg-white" /><div className="p-5"><div className="h-5 w-2/3 rounded bg-[#d7cbb9]" /><div className="mt-4 h-3 w-full rounded bg-[#ddd2c2]" /><div className="mt-5 h-10 w-1/2 rounded-full bg-[#d7cbb9]" /></div></div>)}</div>;
}

function Home() {
  const { data: summary } = useGetShowroomSummary({query:{refetchInterval:30000,refetchOnWindowFocus:true}});
  const [location] = useLocation();
  const [category, setCategory] = useState<ProductCategory | 'all'>(() => {
    const requested = new URLSearchParams(window.location.search).get('category');
    return categories.some((item) => item.id === requested) ? requested as ProductCategory | 'all' : 'all';
  });
  const [search, setSearch] = useState('');
  useEffect(() => {
    const handleCategoryChange = (event: Event) => {
      const requested = (event as CustomEvent<ProductCategory | 'all'>).detail;
      if (categories.some((item) => item.id === requested)) setCategory(requested);
    };
    window.addEventListener('sukna-category-change', handleCategoryChange);
    return () => window.removeEventListener('sukna-category-change', handleCategoryChange);
  }, []);
  useEffect(() => {
    const requested = new URL(location, window.location.origin).searchParams.get('category');
    if (categories.some((item) => item.id === requested)) setCategory(requested as ProductCategory | 'all');
  }, [location]);
  const params = useMemo(() => ({ ...(category !== 'all' ? { category } : {}), ...(search.trim() ? { q: search.trim().slice(0, 80) } : {}) }), [category, search]);
  const productsQuery = useListProducts(params, { query: { refetchInterval: 30000, refetchOnWindowFocus: true } });
  const products = productsQuery.data || [];
  const [selected, setSelected] = useState<Product | null>(null);
  return <AppShell><main>
    <section className="bg-[#f1ede5] text-[#203b5e]">
      <div className="mx-auto grid min-h-[430px] max-w-[1280px] items-center gap-8 px-5 py-10 md:grid-cols-[1fr_.92fr] md:px-10 md:py-14">
        <div className="reveal max-w-xl">
          <div className="arabic mb-5 inline-flex items-center gap-2 rounded-full border border-[#ded2bf] bg-white/75 px-4 py-2 text-xs text-[#80623c] shadow-sm"><Sparkles size={14} /> ورشة أردنية · تفصيل على القياس</div>
          <p className="arabic text-sm text-[#8d6e47]">خشب مضبوط على مقاس بيتك</p>
          <h1 className="arabic mt-3 text-4xl font-semibold leading-[1.35] md:text-6xl">قطعة تناسب<br className="hidden sm:block" /> مساحتك تماماً.</h1>
          <p className="arabic mt-5 max-w-md text-sm leading-8 text-[#5f625f] md:text-base">اختر قطعة من المعرض، حدّد لونها ومقاسها، واترك تنفيذها لحرفيي سكنى في عمّان.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#showroom" className="arabic inline-flex items-center gap-3 rounded-full bg-[#203b5e] px-6 py-3.5 font-semibold text-white shadow-sm transition-all hover:-translate-y-px hover:bg-[#2d5078] hover:shadow-md active:translate-y-0">تصفّح القطع <ArrowLeft size={16} /></a>
            <Link href="/room-planner" className="arabic rounded-full border border-[#cfc2af] bg-white/70 px-6 py-3.5 transition-all hover:bg-white hover:shadow-sm">ابدأ بقياس غرفتك</Link>
          </div>
          <div className="arabic mt-8 flex flex-wrap gap-x-8 gap-y-3 border-t border-[#d9d0c2] pt-4 text-xs text-[#65645f]">
            <span><b className="block text-base text-[#203b5e]">{summary?.productCount ?? '—'}</b>تصميم في المعرض</span><span><b className="block text-base text-[#203b5e]">مصنوع محلياً</b>في عمّان</span><span><b className="block text-base text-[#203b5e]">على مقاسك</b>من أول قياس</span>
          </div>
        </div>
        <div className="relative mx-auto w-full max-w-[520px] reveal" style={{ animationDelay: '120ms' }}>
          <div className="overflow-hidden rounded-[1.5rem] border border-[#e2d9cb] bg-white p-2 shadow-[0_8px_28px_rgba(43,51,62,.07)]">
            <img src={`${ASSET}headboard-storage.webp`} alt="تفاصيل الرفوف المدمجة في تصميم لوح السرير" className="aspect-square w-full rounded-[1.1rem] bg-white object-contain" />
          </div>
          <div className="arabic absolute bottom-5 right-5 rounded-xl border border-[#eee6da] bg-white/95 px-4 py-3 shadow-md"><p className="text-xs text-[#766b5c]">تفصيل عملي، كل يوم</p><b className="mt-1 block text-sm">رفوف مدمجة · تصميم حسب طلبك</b></div>
        </div>
      </div>
    </section>
    <section className="mx-auto max-w-[1440px] px-5 py-16 md:px-10 md:py-24" id="showroom">
      <div className="mb-9 flex flex-wrap items-end justify-between gap-5">
        <div><p className="arabic text-xs font-semibold tracking-widest text-[#b37f42]">معرض سكنى</p><h2 className="arabic mt-2 text-3xl font-semibold text-[#203b5e] md:text-4xl">اختر البداية.</h2><p className="arabic mt-2 text-sm text-[#766b5c]">كل قطعة قابلة للتعديل على قياسك وذوقك.</p></div>
        <label className="relative w-full max-w-xs"><span className="sr-only">ابحث في الأثاث</span><Search size={17} className="absolute right-4 top-3.5 text-[#766b5c]" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="ابحث عن قطعة..." className="arabic h-12 w-full rounded-full border border-[#d9cfbf] bg-[#fbf8f1] pr-11 pl-4 text-sm" /></label>
      </div>
      <div className="mb-7 flex gap-2 overflow-x-auto pb-2" role="group" aria-label="تصفية حسب نوع الأثاث">{categories.map(item => <button key={item.id} onClick={() => setCategory(item.id)} aria-pressed={category === item.id} className={`arabic shrink-0 rounded-full border px-5 py-2.5 text-sm shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 ${category === item.id ? 'border-[#203b5e] bg-[#203b5e] text-white shadow-md' : 'border-[#d9cfbf] bg-[#f8f4eb] hover:bg-white'}`}>{item.label}</button>)}</div>
      {productsQuery.isLoading ? <LoadingCards /> : productsQuery.isError ? <div className="arabic rounded-3xl border border-[#d9cfbf] bg-[#fbf8f1] p-10 text-center"><p>تعذر تحميل المعرض الآن.</p><button onClick={() => void productsQuery.refetch()} className="mt-4 rounded-full bg-[#203b5e] px-5 py-3 text-white">حاول مجدداً</button></div> : products.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{products.map(p => <ProductCard key={p.id} product={p} onSelect={setSelected} />)}</div> : <div className="arabic rounded-[2rem] border border-dashed border-[#cbbca5] bg-[#fbf8f1] px-6 py-16 text-center"><Armchair className="mx-auto text-[#b7864a]" size={34} /><h3 className="mt-4 text-xl">لا توجد قطع في هذا القسم بعد</h3><p className="mt-2 text-sm text-[#766b5c]">اختر قسماً آخر أو تواصل معنا لتصميم قطعة خاصة.</p></div>}
    </section>
    <section className="mx-auto max-w-[1440px] px-5 pb-20 md:px-10">
      <div className="grid overflow-hidden rounded-[2rem] bg-[#e8ddcb] md:grid-cols-[1.1fr_.9fr]">
        <div className="arabic flex flex-col justify-center p-8 md:p-14"><p className="text-xs font-semibold tracking-widest text-[#a87943]">من بيتك إلى ورشتنا</p><h2 className="mt-3 text-3xl font-semibold leading-relaxed text-[#203b5e] md:text-4xl">ابدأ بالمكان.<br />ونصنع القطعة المناسبة.</h2><p className="mt-4 max-w-lg leading-8 text-[#615c54]">أدخل قياسات الغرفة، أرفق صورة إن أحببت، وشاهد المساحة المتاحة حول الأثاث قبل إرسال طلبك.</p><Link href="/room-planner" className="mt-7 inline-flex w-fit items-center gap-2 rounded-full bg-[#203b5e] px-6 py-3 text-white">خطط مساحتك <ArrowLeft size={16} /></Link></div>
        <img src={`${ASSET}bed-white.webp`} alt="سرير أبيض بتصميم تخزين مدمج" className="h-full min-h-72 w-full object-cover" />
      </div>
    </section>
  </main>{selected && <CustomizeDialog key={selected.id} product={selected} onClose={() => setSelected(null)} />}</AppShell>;
}

function CustomizeDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const productQuery = useGetProduct(product.id, { query: { queryKey: getGetProductQueryKey(product.id), refetchInterval: 30000 } });
  const currentProduct = productQuery.data || product;
  const soldOut = productQuery.isError || !currentProduct.available || currentProduct.stockQuantity === 0;
  const quantityLimit = currentProduct.stockQuantity ?? 10;
  const [swatch, setSwatch] = useState(() => {
    const savedHex = readShowroomPreferences().finishHex;
    return product.swatches.find((item) => item.hex.toLowerCase() === savedHex?.toLowerCase()) ?? product.swatches[0];
  });
  const thicknessOptions = Array.from(new Set([18, 25, ...currentProduct.thicknessOptionsMm, ...(currentProduct.thicknessMm ? [currentProduct.thicknessMm] : [])])).sort((a, b) => a - b);
  const [selectedThickness,setSelectedThickness] = useState<number|null>(product.thicknessOptionsMm[0] ?? product.thicknessMm ?? 18);
  const productImages = Array.from(new Set([currentProduct.imageUrl, ...(currentProduct.images ?? [])].filter((image): image is string => Boolean(image))));
  const [activeImage, setActiveImage] = useState<string | null>(productImages[0] ?? null);
  const dims = currentProduct.standardDimensions.match(/\d+/g)?.slice(0, 3).map(Number) || [200, 160, 45];
  const [length, setLength] = useState(() => readShowroomPreferences(product.id).dimensions?.lengthCm ?? dims[0] ?? 200);
  const [width, setWidth] = useState(() => readShowroomPreferences(product.id).dimensions?.widthCm ?? dims[1] ?? 160);
  const [height, setHeight] = useState(() => readShowroomPreferences(product.id).dimensions?.heightCm ?? dims[2] ?? 45);
  const [notes, setNotes] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [savedRoom, setSavedRoom] = useState<RoomData | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const itemDimensions: DimensionsCm = { lengthCm: Number(length), widthCm: Number(width), heightCm: Number(height) };
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('sukna-room') || 'null');
      if (saved && typeof saved === 'object' && isValidDimensionsCm(saved as RoomData, 5000, 1000)) setSavedRoom(saved as RoomData);
    } catch {
      setSavedRoom(null);
    }
  }, []);
  useEffect(() => {
    saveShowroomDimensions(product.id, { lengthCm: length, widthCm: width, heightCm: height });
  }, [product.id, length, width, height]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    dialog?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, select, a[href]'));
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, []);
  const add = () => {
    if (!swatch || !isValidDimensionsCm(itemDimensions)) return;
    if (soldOut || quantity > quantityLimit) return;
    const savedSpaceTest = readProductSpaceTest(currentProduct.id);
    const item: CartItem = {
      key: `${currentProduct.id}-${Date.now()}`,
      productId: currentProduct.id,
      nameAr: currentProduct.nameAr,
      price: discountedPrice(currentProduct),
      image: currentProduct.imageUrl || currentProduct.images?.[0] || null,
      woodTypeAr: currentProduct.woodTypeAr,
      colorNameAr: swatch.nameAr,
      colorHex: swatch.hex,
      thicknessMm: selectedThickness,
      dimensions: { lengthCm: Number(length), widthCm: Number(width), heightCm: Number(height) },
      roomDimensions: savedSpaceTest?.roomDimensions ?? null,
      roomPhotoPath: savedSpaceTest?.roomPhotoPath ?? null,
      roomPhotoThumbnail: savedSpaceTest?.roomPhotoThumbnail ?? null,
      notes: notes.trim().slice(0,1000),
      quantity,
    };
    let cart: CartItem[] = [];
    try { cart = JSON.parse(localStorage.getItem('sukna-cart') || '[]') as CartItem[]; } catch { cart = []; }
    localStorage.setItem('sukna-cart', JSON.stringify([...cart, item]));
    window.dispatchEvent(new Event('sukna-cart-change'));
    onClose();
  };
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#182b40]/65 p-0 backdrop-blur-sm sm:items-center sm:p-5" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="customize-title" className="max-h-[94dvh] w-full max-w-4xl overflow-y-auto rounded-t-[1.5rem] bg-[#f8f4eb] shadow-2xl sm:rounded-[1.5rem]">
      <div className="flex items-center justify-between border-b border-[#e1d7c7] p-5"><h2 id="customize-title" className="arabic text-xl font-semibold">خصّص قطعتك</h2><button onClick={onClose} aria-label="إغلاق" className="rounded-full p-2 hover:bg-[#e8ddcb]"><X /></button></div>
      <div className="grid md:grid-cols-[.9fr_1.1fr]">
        <div className="p-4 md:p-6">
          <div className="aspect-square overflow-hidden rounded-2xl border border-[#ece7df] bg-white shadow-[0_4px_18px_rgba(43,51,62,.06)]">
            {activeImage ? <img src={activeImage} alt={currentProduct.nameAr} className="h-full w-full object-contain" /> : <div className="grid h-full place-items-center text-[#766b5c]"><Armchair size={56} strokeWidth={1} /><span className="sr-only">صورة المنتج غير متوفرة</span></div>}
          </div>
          {swatch && <div aria-live="polite" className="mt-3 flex items-center gap-3 rounded-xl border border-[#e4dbce] bg-white p-3 text-sm"><span className="h-9 w-9 shrink-0 rounded-full border border-black/10 shadow-sm" style={{ background: swatch.hex }} /><div><b>{swatch.nameAr}</b><p className="text-xs text-[#766b5c]">معاينة تشطيب تقريبية؛ الصورة لا تمثل لوناً مصوراً خاصاً</p></div></div>}
          {productImages.length > 1 && <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-5" aria-label="صور المنتج">
            {productImages.map((image, index) => <button key={image} type="button" onClick={() => setActiveImage(image)} aria-label={`عرض الصورة ${index + 1}`} aria-pressed={activeImage === image} className={`aspect-square overflow-hidden rounded-lg border bg-white shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 ${activeImage === image ? 'border-[#203b5e] ring-2 ring-[#c09258]' : 'border-[#e4dbce]'}`}><img src={image} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" /></button>)}
          </div>}
        </div>
        <div className="arabic p-6 md:p-8">{productQuery.isLoading&&<p role="status" className="mb-2 text-xs text-[#766b5c]">جارٍ تحديث مواصفات القطعة…</p>}<p className="text-sm text-[#a87943]">{currentProduct.woodTypeAr}{currentProduct.thicknessMm ? ` · سماكة ${currentProduct.thicknessMm} ملم` : ''}{currentProduct.stockQuantity !== null && currentProduct.stockQuantity !== undefined ? ` · المتاح ${currentProduct.stockQuantity} قطعة` : ' · تفصيل حسب الطلب'}</p><h3 className="mt-2 text-2xl font-semibold">{currentProduct.nameAr}</h3><p className="mt-3 text-sm leading-7 text-[#71695f]">{currentProduct.descriptionAr}</p>
            <fieldset className="mt-6"><legend className="mb-3 text-sm font-semibold">اللون والتشطيب</legend><div className="flex flex-wrap gap-3">{currentProduct.swatches.map(s => <button key={s.id} type="button" onClick={() => { setSwatch(s); saveShowroomFinish(s.hex); }} aria-pressed={swatch?.id === s.id} className={`flex items-center gap-2 rounded-full border px-3 py-2 text-xs shadow-sm transition-all hover:-translate-y-px hover:shadow-md active:translate-y-0 ${swatch?.id === s.id ? 'border-[#203b5e] bg-[#e8ddcb] shadow-md ring-1 ring-[#203b5e]/15' : 'border-[#d8cdbb] bg-white/70'}`}><span className="h-5 w-5 rounded-full border border-black/10 shadow-sm" style={{ background: s.hex }} />{s.nameAr}</button>)}</div></fieldset>
          <fieldset className="mt-5"><legend className="text-sm font-semibold">سماكة الخشب</legend><div className="mt-2 flex flex-wrap gap-2">{thicknessOptions.map(mm=><button key={mm} type="button" aria-pressed={selectedThickness === mm} onClick={()=>setSelectedThickness(mm)} className={`rounded-full border px-4 py-2 text-sm transition-colors ${selectedThickness === mm ? 'border-[#203b5e] bg-[#203b5e] text-white' : 'border-[#d8cdbb] bg-[#fffdf8] hover:bg-[#eee4d4]'}`}>{mm} ملم</button>)}</div></fieldset>
           <div className="mt-6">
             <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
               <p className="text-sm font-semibold">قياسات قطعة الأثاث</p>
               <button type="button" onClick={() => { const defaultSwatch = product.swatches[0]; setSwatch(defaultSwatch); if (defaultSwatch) saveShowroomFinish(defaultSwatch.hex); setLength(dims[0] || 200); setWidth(dims[1] || 160); setHeight(dims[2] || 45); }} className="shrink-0 rounded-full border border-[#d8cdbb] px-3 py-1.5 text-xs text-[#203b5e] hover:bg-[#eee4d4]" data-testid="button-reset-customization">إعادة ضبط اللون والقياسات</button>
             </div>
             <DimensionFields value={itemDimensions} onChange={(next) => { setLength(next.lengthCm); setWidth(next.widthCm); setHeight(next.heightCm); }} idPrefix={`custom-${currentProduct.id}`} />
             <p className="mt-2 text-xs text-[#766b5c]">تُحفظ هذه الأبعاد لهذا المنتج فقط وتُرسل مع القطعة إلى السلة والطلب.</p>
             {savedRoom
               ? <div className="mt-4"><p className="mb-2 text-xs font-semibold">مقارنة تقريبية مع مساحة غرفتك المحفوظة</p><RoomSpacePreview room={savedRoom} item={itemDimensions} itemName={currentProduct.nameAr} /></div>
               : <Link href="/room-planner" className="mt-3 inline-flex rounded-full border border-[#cdbfa8] px-4 py-2 text-xs text-[#203b5e] hover:bg-[#eee4d4]">أدخل قياسات غرفتك واعرض المعاينة الحية</Link>}
             <Link href={`/room-planner?productId=${encodeURIComponent(currentProduct.id)}`} className="mt-3 inline-flex rounded-full border border-[#cdbfa8] px-4 py-2 text-xs text-[#203b5e] hover:bg-[#eee4d4]">افحص هذا المنتج في مخطط الغرفة</Link>
           </div>
          <label className="mt-5 block text-xs text-[#74695a]">ملاحظات للورشة<textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={1000} rows={2} placeholder="مثلاً: درج إضافي من الجهة اليمنى" className="mt-1 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] p-3 text-sm" /></label>
          <div className="mt-5 rounded-xl border border-[#e1d7c7] bg-[#fffdf8] px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-3"><span className="text-[#766b5c]">السعر التقديري للقطعة</span><span>{money(discountedPrice(currentProduct))}</span></div>
            <div className="mt-2 flex items-center justify-between gap-3"><span className="text-[#766b5c]">الكمية</span><div className="flex items-center gap-3 rounded-full border border-[#d8cdbb] px-3 py-1.5"><button type="button" onClick={() => setQuantity(Math.max(1, quantity - 1))} aria-label="تقليل الكمية"><Minus size={15} /></button><span aria-live="polite">{quantity}</span><button type="button" onClick={() => setQuantity(Math.min(quantityLimit, quantity + 1))} aria-label="زيادة الكمية" disabled={quantity >= quantityLimit}><Plus size={15} /></button></div></div>
            {(currentProduct.discountPercent ?? 0) > 0 && <div className="mt-2 flex items-center justify-between gap-3 text-[#8c7761]"><span>خصم السعر الأساسي</span><span>{money((currentProduct.basePriceJod - discountedPrice(currentProduct)) * quantity)}</span></div>}
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#e8dfd2] pt-3 font-semibold text-[#203b5e]"><span>الإجمالي التقديري</span><span>{money(discountedPrice(currentProduct) * quantity)}</span></div>
            <p className="mt-2 text-[11px] leading-5 text-[#766b5c]">تؤكد الورشة السعر النهائي بعد مراجعة القياسات والتفاصيل.</p>
          </div>
          <button onClick={add} disabled={!swatch || !length || !width || !height || soldOut || quantity > quantityLimit} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-[#203b5e] px-5 py-3.5 font-semibold text-white hover:bg-[#2e5077] disabled:opacity-40">{soldOut?'غير متاح حالياً':'أضف إلى السلة'} <ShoppingBag size={17} /></button>
        </div>
      </div>
    </section>
  </div>;
}

async function uploadFile(
  file: File,
  purpose: UploadInput['purpose'],
  create: ReturnType<typeof useCreateUploadUrl>['mutateAsync'],
  onPrepared?: (file: File) => void,
): Promise<string> {
  if (purpose === 'product-image') {
    const validationError = validateProductImage(file);
    if (validationError) throw new Error(validationError);
  } else if (!safeFile(file,purpose)) {
    throw new Error(purpose==='receipt'?'أرفق صورة أو PDF بحجم لا يتجاوز 10 ميغابايت.':'أرفق صورة بحجم لا يتجاوز 10 ميغابايت.');
  }
  const preparedFile = purpose === 'product-image' ? await optimizeProductImage(file) : file;
  if (purpose === 'product-image' && preparedFile.size > MAX_PRODUCT_IMAGE_UPLOAD_BYTES) {
    throw new Error('الصورة بعد الضغط ما زالت كبيرة. جرّب صورة أخرى.');
  }
  onPrepared?.(preparedFile);

  let target: Awaited<ReturnType<typeof create>>;
  try {
    target = await create({ data: { purpose, fileName: preparedFile.name.slice(0,160), contentType: preparedFile.type, sizeBytes: preparedFile.size } });
  } catch (error) {
    const serverMessage = uploadApiErrorMessage(error);
    if (serverMessage) throw new Error(serverMessage);
    throw new Error(purpose === 'product-image'
      ? 'تعذر تجهيز رابط رفع الصورة. أعد تسجيل الدخول إلى الإدارة وتحقق من اتصال التخزين.'
      : 'تعذر تجهيز رابط رفع الملف. حاول مرة أخرى.');
  }
  let response: Response;
  try {
    response = await fetch(target.signedUrl, { method: 'PUT', headers: { 'Content-Type': preparedFile.type }, body: preparedFile });
  } catch {
    throw new Error(purpose === 'product-image'
      ? 'تعذر الاتصال بمساحة تخزين الصور. تحقق من الاتصال ثم حاول مرة أخرى.'
      : 'تعذر الاتصال بمساحة التخزين. حاول مرة أخرى.');
  }
  if (!response.ok) {
    throw new Error(purpose === 'product-image'
      ? 'تعذر حفظ الصورة في مساحة التخزين. تحقق من صلاحية التخزين ثم حاول مرة أخرى.'
      : 'لم نتمكن من رفع الملف. حاول مرة أخرى.');
  }
  let completed: Response;
  try {
    completed = await fetch('/api/uploads/complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose, objectPath: target.objectPath }),
    });
  } catch {
    throw new Error(purpose === 'product-image' ? 'تعذر تأكيد حفظ الصورة. حاول رفعها مرة أخرى.' : 'تعذر تأكيد حفظ الملف. حاول رفعه مرة أخرى.');
  }
  if (!completed.ok) {
    const body = await completed.json().catch(() => null) as { error?: unknown } | null;
    throw new Error(typeof body?.error === 'string' ? body.error : 'تعذر التحقق من الملف المرفوع. ارفع الملف مجدداً.');
  }
  if (purpose === 'product-image') {
    return `/api/storage/products/${target.objectPath.replace(/^\/objects\//, '')}`;
  }
  return target.objectPath;
}

function RoomPlanner() {
  const createUpload = useCreateUploadUrl();
  const productsQuery = useListProducts(undefined, { query: { refetchInterval: 30000, refetchOnWindowFocus: true } });
  const [roomDimensions,setRoomDimensions] = useState<DimensionsCm>({ lengthCm: 420, widthCm: 360, heightCm: 270 });
  const [itemDimensions,setItemDimensions] = useState<DimensionsCm>({ lengthCm: 200, widthCm: 120, heightCm: 110 });
  const [cartItems,setCartItems] = useState<CartItem[]>([]);
  const [requestedTarget] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const cartKey = params.get('cartItem');
    const productId = params.get('productId');
    return cartKey ? `cart:${cartKey}` : productId ? `product:${productId}` : '';
  });
  const [selectedTarget,setSelectedTarget] = useState(requestedTarget);
  const [cartLoaded,setCartLoaded] = useState(false);
  const initialTargetApplied = useRef(false);
  const [file,setFile] = useState<File | null>(null);
  const [photoPath,setPhotoPath] = useState('');
  const [photoThumbnail,setPhotoThumbnail] = useState<string | null>(null);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const area = isValidDimensionsCm(roomDimensions, 5000, 1000)
    ? (roomDimensions.lengthCm * roomDimensions.widthCm / 10000).toFixed(2)
    : '—';
  const availableProducts = useMemo(() => Array.isArray(productsQuery.data) ? productsQuery.data : [], [productsQuery.data]);
  const selectedCartItem = selectedTarget.startsWith('cart:')
    ? cartItems.find((item) => item.key === selectedTarget.slice(5))
    : undefined;
  const selectedProduct = selectedTarget.startsWith('product:')
    ? availableProducts.find((product) => product.id === selectedTarget.slice(8))
    : undefined;
  const itemName = selectedCartItem?.nameAr ?? selectedProduct?.nameAr ?? 'قطعة مقترحة';
  useEffect(() => {
    const savedRoom = readStoredRoomData();
    if (savedRoom) {
      setRoomDimensions(savedRoom);
      setPhotoPath(savedRoom.photoPath ?? '');
      setPhotoThumbnail(savedRoom.thumbnailDataUrl ?? null);
    }
    const refreshCart = () => setCartItems(readCartItemsFromStorage());
    refreshCart();
    setCartLoaded(true);
    window.addEventListener('sukna-cart-change', refreshCart);
    return () => window.removeEventListener('sukna-cart-change', refreshCart);
  }, []);
  const selectTarget = (value: string) => {
    setSelectedTarget(value);
    setError('');
    setMessage('');
    if (value.startsWith('cart:')) {
      const item = cartItems.find((candidate) => candidate.key === value.slice(5));
      if (item) {
        setItemDimensions(item.dimensions);
        if (item.roomDimensions) setRoomDimensions(item.roomDimensions);
        setPhotoPath(item.roomPhotoPath ?? '');
        setPhotoThumbnail(item.roomPhotoThumbnail ?? null);
        setFile(null);
      }
      return;
    }
    if (value.startsWith('product:')) {
      const product = availableProducts.find((candidate) => candidate.id === value.slice(8));
      if (product) {
        setItemDimensions(getProductDimensionDefaults(product));
        const savedTest = readProductSpaceTest(product.id);
        if (savedTest) {
          setRoomDimensions(savedTest.roomDimensions);
          setPhotoPath(savedTest.roomPhotoPath ?? '');
          setPhotoThumbnail(savedTest.roomPhotoThumbnail ?? null);
        } else {
          setPhotoPath('');
          setPhotoThumbnail(null);
        }
        setFile(null);
      }
      return;
    }
    setItemDimensions({ lengthCm: 200, widthCm: 120, heightCm: 110 });
  };
  useEffect(() => {
    if (!requestedTarget || initialTargetApplied.current) return;
    if (requestedTarget.startsWith('cart:')) {
      if (!cartLoaded) return;
      const item = cartItems.find((candidate) => candidate.key === requestedTarget.slice(5));
      if (item) {
        setItemDimensions(item.dimensions);
        if (item.roomDimensions) setRoomDimensions(item.roomDimensions);
        if (item.roomPhotoPath) setPhotoPath(item.roomPhotoPath);
        if (item.roomPhotoThumbnail) setPhotoThumbnail(item.roomPhotoThumbnail);
      } else {
        setSelectedTarget('');
        setError('لم نعثر على قطعة السلة المطلوبة. اخترها من القائمة يدوياً.');
      }
      initialTargetApplied.current = true;
      return;
    }
    if (requestedTarget.startsWith('product:')) {
      if (productsQuery.isLoading) return;
      const product = availableProducts.find((candidate) => candidate.id === requestedTarget.slice(8));
      if (product) {
        setItemDimensions(getProductDimensionDefaults(product));
        const savedTest = readProductSpaceTest(product.id);
        if (savedTest) {
          setRoomDimensions(savedTest.roomDimensions);
          setPhotoPath(savedTest.roomPhotoPath ?? '');
          setPhotoThumbnail(savedTest.roomPhotoThumbnail);
        }
      }
      else {
        setSelectedTarget('');
        setError('لم نعثر على المنتج المطلوب. اختره من القائمة يدوياً.');
      }
      initialTargetApplied.current = true;
    }
  }, [requestedTarget, cartLoaded, cartItems, availableProducts, productsQuery.data, productsQuery.isLoading]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');
    if (!isValidDimensionsCm(roomDimensions, 5000, 1000)) {
      setError('تحقق من أبعاد الغرفة؛ الطول والعرض حتى 50 م والارتفاع حتى 10 م.');
      return;
    }
    if (selectedTarget && !isValidDimensionsCm(itemDimensions)) {
      setError('أدخل أبعاداً صحيحة للقطعة؛ الحد الأقصى 20 م لكل بُعد.');
      return;
    }
    let path = photoPath;
    let thumbnail = photoThumbnail;
    let photoWarning = '';
    if (file) {
      try {
        path = await uploadFile(file, 'room-photo', createUpload.mutateAsync);
      } catch (err) {
        path = '';
        thumbnail = null;
        photoWarning = err instanceof Error ? err.message : 'تعذر رفع الصورة، لكن يمكنك حفظ القياسات يدوياً.';
      }
    }
    const room: RoomData = {
      ...roomDimensions,
      ...(path ? { photoPath: path } : {}),
      ...(path && thumbnail && isSafeRoomThumbnail(thumbnail) ? { thumbnailDataUrl: thumbnail } : {}),
    };
    try {
      localStorage.setItem('sukna-room', JSON.stringify(room));
      setPhotoPath(path);
      if (path) setFile(null);
    } catch {
      setError('تعذر حفظ القياسات في هذا المتصفح. فعّل مساحة التخزين أو احتفظ بها لإدخالها عند الطلب.');
      return;
    }
    let itemMessage = '';
    if (selectedTarget.startsWith('cart:')) {
      const key = selectedTarget.slice(5);
      const currentCart = readCartItemsFromStorage();
      let found = false;
      const updatedCart = currentCart.map((item) => {
        if (item.key !== key) return item;
        found = true;
        saveShowroomDimensions(item.productId, itemDimensions);
        return {
          ...item,
          dimensions: itemDimensions,
          roomDimensions: { ...roomDimensions },
          roomPhotoPath: path || null,
          roomPhotoThumbnail: path && thumbnail ? thumbnail : null,
        };
      });
      if (!found) {
        setError('لم تعد القطعة المختارة موجودة في السلة. اخترها من جديد ثم احفظ القياسات.');
        return;
      }
      try {
        localStorage.setItem('sukna-cart', JSON.stringify(updatedCart));
        setCartItems(updatedCart);
        window.dispatchEvent(new Event('sukna-cart-change'));
        itemMessage = 'تم تطبيق أبعادها على قطعة السلة المحددة.';
      } catch {
        setError('حُفظت قياسات الغرفة، لكن تعذر تحديث السلة في هذا المتصفح.');
        return;
      }
    } else if (selectedTarget.startsWith('product:') && selectedProduct) {
      const dimensionsSaved = saveShowroomDimensions(selectedProduct.id, itemDimensions);
      const spaceSaved = saveProductSpaceTest(selectedProduct.id, {
        roomDimensions: { ...roomDimensions },
        roomPhotoPath: path || null,
        roomPhotoThumbnail: path && thumbnail ? thumbnail : null,
      });
      itemMessage = dimensionsSaved && spaceSaved
        ? `حُفظت أبعاد ${selectedProduct.nameAr} وفحص المساحة والصورة لهذا المنتج لاستخدامها في السلة.`
        : 'تعذر حفظ إعدادات المساحة لهذا المنتج في المتصفح. يمكنك تطبيق القياسات مباشرة على قطعة من السلة.';
    }
    setMessage(`${itemMessage ? `تم حفظ قياسات المساحة. ${itemMessage}` : 'تم حفظ قياسات المساحة.'} ستظهر القياسات في ملخص الطلب وPDF ورسالة واتساب.${path ? ' وأُرفقت صورة المساحة.' : ''}${photoWarning ? ` لم تُحفظ الصورة: ${photoWarning}` : ''}`);
  };
  return <AppShell><main className="mx-auto min-h-[65vh] max-w-6xl px-5 py-12 md:px-10 md:py-20">
    <p className="arabic text-xs font-semibold tracking-widest text-[#a87943]">خطوة قبل التفصيل</p><h1 className="arabic mt-3 text-4xl font-semibold text-[#203b5e]">مساحتك، كما هي.</h1><p className="arabic mt-3 max-w-2xl leading-8 text-[#72695e]">أدخل أبعاد الغرفة وحدد قطعة لمراجعة ملاءمتها. يمكنك التصوير مباشرة، أو رفع صورة، أو المتابعة بالقياسات اليدوية إذا لم تتوفر الكاميرا. القياسات والمعاينة تقديرية وتؤكدها الورشة قبل التصنيع.</p>
    <div className="mt-9 grid gap-7 lg:grid-cols-[1fr_.85fr]">
      <form onSubmit={save} className="arabic rounded-[1.8rem] border border-[#ded4c3] bg-[#fbf8f1] p-6 md:p-9">
        <h2 className="text-xl font-semibold">أبعاد الغرفة</h2>
        <div className="mt-5">
          <DimensionFields value={roomDimensions} onChange={(next) => { setRoomDimensions(next); setMessage(''); setError(''); }} idPrefix="room-space" maxCm={5000} heightMaxCm={1000} />
          <p className="mt-2 text-xs leading-6 text-[#766b5c]">تُحفظ داخلياً بالسنتيمتر حتى عند الإدخال بالمتر. يمكنك تعديلها لاحقاً أو إدخالها يدوياً دون كاميرا.</p>
        </div>
        <div className="mt-8 rounded-2xl border border-[#d8cdbb] p-4">
          <h3 className="font-semibold">أبعاد قطعة الأثاث</h3>
          <p className="mt-1 text-xs leading-6 text-[#766b5c]">اختر منتجاً لحفظ الأبعاد له، أو اختر قطعة سلة لتعديلها مباشرة.</p>
          <label className="mt-3 block text-sm">القطعة التي تريد تطبيق القياسات عليها
            <select value={selectedTarget} onChange={(event) => selectTarget(event.target.value)} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-3">
              <option value="">معاينة عامة — لا تغيّر أبعاد منتج</option>
              {cartItems.length > 0 && <optgroup label="قطع السلة">{cartItems.map((item) => <option key={item.key} value={`cart:${item.key}`}>{item.nameAr} · {item.colorNameAr}</option>)}</optgroup>}
              <optgroup label={productsQuery.isLoading ? "جارٍ تحميل المعرض…" : "منتجات المعرض"}>{availableProducts.map((product) => <option key={product.id} value={`product:${product.id}`}>{product.nameAr}</option>)}</optgroup>
            </select>
          </label>
          <div className="mt-4"><DimensionFields value={itemDimensions} onChange={(next) => { setItemDimensions(next); setMessage(''); setError(''); }} idPrefix="furniture-space" maxCm={2000} /></div>
          <p className="mt-2 text-xs leading-6 text-[#766b5c]">تُحفظ القياسات للقطعة المحددة فقط؛ لا تنتقل تلقائياً إلى منتج آخر.</p>
        </div>
        <RoomCameraCapture
          dimensions={roomDimensions}
          itemName={itemName}
          file={file}
          thumbnailDataUrl={photoThumbnail}
          hasSavedPhoto={Boolean(photoPath)}
          onImageChange={(nextFile, thumbnail) => {
            setFile(nextFile);
            setPhotoThumbnail(thumbnail);
            setPhotoPath('');
            setError('');
            setMessage('');
          }}
        />
        <button disabled={createUpload.isPending} className="arabic mt-6 inline-flex items-center gap-2 rounded-full bg-[#203b5e] px-6 py-3.5 font-semibold text-white disabled:opacity-60">{createUpload.isPending ? <LoaderCircle className="animate-spin" size={17} /> : <Check size={17} />} احفظ وأكمل</button>
        {error && <p role="alert" className="arabic mt-4 text-sm text-[#a53932]">{error}</p>}
        {message && <p role="status" className="arabic mt-4 text-sm leading-6 text-[#416247]">{message}</p>}
      </form>
      <aside className="arabic rounded-[1.8rem] bg-[#e8ddcb] p-6 md:p-9"><div className="flex items-center justify-between"><div><p className="text-xs font-semibold text-[#9c7141]">معاينة تقريبية</p><h2 className="mt-2 text-2xl font-semibold text-[#203b5e]">خريطة المساحة</h2></div><Ruler className="text-[#a87943]" size={28} /></div>
        <div className="mt-6"><RoomSpacePreview room={roomDimensions} item={itemDimensions} itemName={itemName} /></div>
        <p className="mt-5 text-sm text-[#5e594f]">المساحة التقديرية <b className="text-[#203b5e]">{area} م²</b></p><p className="mt-2 text-xs leading-6 text-[#72695e]">المستطيل الذهبي هو الأثاث المختار. تأكد من ترك ممر حركة حوله، واحتسب مساحة فتح الأبواب والأدراج قبل اعتماد القياس.</p>
        <ClearanceCheck roomLength={roomDimensions.lengthCm} roomWidth={roomDimensions.widthCm} roomHeight={roomDimensions.heightCm} itemDimensions={itemDimensions} onItemDimensionsChange={setItemDimensions} />
        <div className="mt-6 flex gap-2"><Link href="/#showroom" className="rounded-full border border-[#b6a68f] px-4 py-2 text-sm hover:bg-white/40">تصفح القطع</Link><Link href="/cart" className="rounded-full bg-[#203b5e] px-4 py-2 text-sm text-white">تابع للسلة</Link></div>
      </aside>
    </div>
  </main></AppShell>;
}

function CartPage() {
  const [recoveryAttemptKey,setRecoveryAttemptKey] = useState<string | null>(loadCheckoutAttemptKey);
  const checkoutAttempt = useRef<CheckoutAttempt | null>(recoveryAttemptKey ? { key: recoveryAttemptKey, fingerprint: null } : null);
  const recoveryRequested = useRef<string | null>(null);
  const [cart,setCart] = useState<CartItem[]>([]);
  const [editingDimensionsKey,setEditingDimensionsKey] = useState<string | null>(null);
  const [dimensionDraft,setDimensionDraft] = useState<DimensionsCm | null>(null);
  const [dimensionError,setDimensionError] = useState('');
  const [fullName,setFullName] = useState(''); const [phone,setPhone] = useState('');
  const [payment,setPayment] = useState<'cash'|'cliq'>('cash'); const [reference,setReference] = useState('');
  const [receipt,setReceipt] = useState<File | null>(null);
  const [roomDimensions,setRoomDimensions] = useState<RoomData | null>(null); const [notes,setNotes] = useState('');
  const [confirmation,setConfirmation] = useState<OrderConfirmationView | null>(null); const [receiptHtml,setReceiptHtml] = useState(''); const [error,setError] = useState('');
  const [pdfError,setPdfError] = useState('');
  const [submitted,setSubmitted] = useState(false); const [touched,setTouched] = useState({fullName:false,phone:false});
  const createOrder = useCreateOrder(); const upload = useCreateUploadUrl();
  const {mutate:recoverPendingOrder,isPending:isRecovering,isError:recoveryFailed,isSuccess:recoveryChecked,reset:resetRecovery} = useRecoverOrder();
  const {data:config} = useGetPublicConfig({query:{queryKey:getGetPublicConfigQueryKey(),refetchInterval:30000,refetchOnWindowFocus:true}});
  const cartProducts = useListProducts(undefined,{query:{refetchInterval:30000,refetchOnWindowFocus:true}});
  const productList = useMemo(() => Array.isArray(cartProducts.data) ? cartProducts.data : [], [cartProducts.data]);
  const liveCart = useMemo(() => cart.map((item) => {
    const product = productList.find((candidate) => candidate.id === item.productId);
    return product ? {...item,price:discountedPrice(product),nameAr:product.nameAr,image:product.imageUrl||product.images[0]||null,woodTypeAr:product.woodTypeAr} : item;
  }),[cart,productList]);
  const stockProblems = Array.isArray(cartProducts.data) && cart.some((item) => {
    const product = productList.find((candidate) => candidate.id === item.productId);
    const totalQuantity = cart.filter((candidate) => candidate.productId === item.productId).reduce((sum,candidate) => sum+candidate.quantity,0);
    return !product || !product.available || product.stockQuantity === 0 || (product.stockQuantity !== null && product.stockQuantity < totalQuantity);
  });
  const total = liveCart.reduce((sum,item) => sum + item.price * item.quantity,0);
  const fullNameValid = isValidFullName(fullName);
  const phoneValid = isValidPhone(phone);
  const fullNameError = !fullName.trim() ? 'الاسم الثلاثي مطلوب.' : 'أدخل الاسم الثلاثي بثلاثة أسماء على الأقل.';
  const phoneError = !phone.trim() ? 'رقم التواصل مطلوب.' : 'أدخل رقم هاتف صحيحاً مع رمز الدولة عند الحاجة.';
  const cliqAvailable = config?.cliqAvailable === true;
  const formReady = fullNameValid && phoneValid && (payment === 'cash' || (payment === 'cliq' && cliqAvailable));
  useEffect(() => {
    if (payment === 'cliq' && config && !config.cliqAvailable) setPayment('cash');
  }, [payment, config?.cliqAvailable]);
  useEffect(() => {
    setCart(readCartItemsFromStorage());
    setRoomDimensions(readStoredRoomData());
  }, []);
  useEffect(() => {
    if (!recoveryAttemptKey || recoveryRequested.current === recoveryAttemptKey) return;
    recoveryRequested.current = recoveryAttemptKey;
    recoverPendingOrder({data:{checkoutAttemptKey:recoveryAttemptKey}}, {
      onSuccess: ({confirmation: recovered}) => {
        if (!recovered) return;
        clearCheckoutAttemptKey(checkoutAttempt);
        setRecoveryAttemptKey(null);
        const recoveredView: OrderConfirmationView = { ...recovered, roomPhotoThumbnail: readRoomThumbnailForConfirmation() };
        setConfirmation(recoveredView);
        setReceiptHtml(buildOrderReceiptHtml(recoveredView));
        clearStoredRoomThumbnails();
        localStorage.removeItem('sukna-cart');
        window.dispatchEvent(new Event('sukna-cart-change'));
      },
    });
  }, [recoveryAttemptKey,recoverPendingOrder]);
  const sync = (items: CartItem[]) => { setCart(items); localStorage.setItem('sukna-cart',JSON.stringify(items)); window.dispatchEvent(new Event('sukna-cart-change')); };
  const remove = (key: string) => sync(cart.filter(i => i.key !== key));
  const updateQuantity = (key: string, quantity: number) => sync(cart.map(i => i.key === key ? {...i,quantity} : i));
  const saveCartItemDimensions = (item: CartItem) => {
    if (!dimensionDraft || !isValidDimensionsCm(dimensionDraft)) {
      setDimensionError('أدخل قياسات صحيحة من 1 إلى 2000 سم لكل بُعد.');
      return;
    }
    const updatedCart = cart.map((candidate) => candidate.key === item.key
      ? { ...candidate, dimensions: dimensionDraft }
      : candidate);
    try {
      localStorage.setItem('sukna-cart', JSON.stringify(updatedCart));
      setCart(updatedCart);
      window.dispatchEvent(new Event('sukna-cart-change'));
      saveShowroomDimensions(item.productId, dimensionDraft);
      setEditingDimensionsKey(null);
      setDimensionDraft(null);
      setDimensionError('');
    } catch {
      setDimensionError('تعذر حفظ القياسات على هذه القطعة في المتصفح.');
    }
  };
  const retryRecovery = () => {
    if (!recoveryAttemptKey) return;
    resetRecovery();
    recoveryRequested.current = recoveryAttemptKey;
    recoverPendingOrder({data:{checkoutAttemptKey:recoveryAttemptKey}}, {
      onSuccess: ({confirmation: recovered}) => {
        if (!recovered) return;
        clearCheckoutAttemptKey(checkoutAttempt);
        setRecoveryAttemptKey(null);
        const recoveredView: OrderConfirmationView = { ...recovered, roomPhotoThumbnail: readRoomThumbnailForConfirmation() };
        setConfirmation(recoveredView);
        setReceiptHtml(buildOrderReceiptHtml(recoveredView));
        clearStoredRoomThumbnails();
        localStorage.removeItem('sukna-cart');
        window.dispatchEvent(new Event('sukna-cart-change'));
      },
    });
  };
  const recoveryBlocked = Boolean(recoveryAttemptKey && (!recoveryChecked || recoveryFailed));
  const complete = async (e: FormEvent) => {
    e.preventDefault(); setSubmitted(true); setError(''); setPdfError('');
    if (!cart.length) { setError('أضف قطعة واحدة على الأقل إلى السلة.'); return; }
    if (!fullNameValid || !phoneValid || (payment !== 'cash' && payment !== 'cliq')) return;
    if (stockProblems) { setError('حدّث السلة قبل إرسال الطلب؛ إحدى القطع غير متاحة حالياً.'); return; }
    if (!config?.backendReady) { setError(config?.setupMessage || 'الاتصال بالورشة غير جاهز حالياً. حاول مرة أخرى بعد قليل.'); return; }
    const dispatchWindow = window.open('', '_blank');
    if (dispatchWindow) { dispatchWindow.opener = null; dispatchWindow.document.title = 'تجهيز تفاصيل الطلب'; }
    try {
      let path = '';
      if (receipt) path = await uploadFile(receipt,'receipt',upload.mutateAsync);
      const itemRoom = cart.find((item) => item.roomDimensions);
      const orderRoomDimensions = roomDimensions ?? itemRoom?.roomDimensions ?? null;
      const orderRoomPhotoPath = roomDimensions?.photoPath
        ?? cart.find((item) => item.roomPhotoPath)?.roomPhotoPath
        ?? null;
      const payload: Omit<OrderInput, 'checkoutAttemptKey'> = {
        fullName: fullName.trim().slice(0,120),
        phone: phone.trim(),
        paymentMethod: payment,
        cliqReference: reference.trim() || null,
        receiptPath: path || null,
        roomPhotoPath: orderRoomPhotoPath,
        roomDimensions: orderRoomDimensions
          ? { lengthCm: orderRoomDimensions.lengthCm, widthCm: orderRoomDimensions.widthCm, heightCm: orderRoomDimensions.heightCm }
          : null,
        notes: notes.trim().slice(0,2000),
        items: cart.map((item) => ({
          productId: item.productId,
          colorNameAr: item.colorNameAr,
          colorHex: item.colorHex,
          thicknessMm: item.thicknessMm,
          dimensions: item.dimensions,
          roomDimensions: item.roomDimensions ?? null,
          roomPhotoPath: item.roomPhotoPath ?? null,
          notes: item.notes,
          quantity: item.quantity,
        })),
      };
      const result = await createOrder.mutateAsync({data:{...payload, checkoutAttemptKey:await getCheckoutAttemptKey(payload,receipt,checkoutAttempt)}});
      clearCheckoutAttemptKey(checkoutAttempt);
      setRecoveryAttemptKey(null);
      const confirmationView: OrderConfirmationView = {
        ...result,
        roomPhotoThumbnail: roomDimensions?.thumbnailDataUrl
          ?? cart.find((item) => item.roomPhotoThumbnail)?.roomPhotoThumbnail
          ?? null,
      };
      setConfirmation(confirmationView);
      clearStoredRoomThumbnails();
      localStorage.removeItem('sukna-cart'); window.dispatchEvent(new Event('sukna-cart-change'));
      setReceiptHtml(buildOrderReceiptHtml(confirmationView));
      let pdfDownloaded = true;
      try {
        await downloadOrderPdf(confirmationView);
      } catch {
        pdfDownloaded = false;
        setPdfError('تم حفظ الطلب، لكن تعذر تنزيل PDF تلقائياً. استخدم زر تنزيل الملخص أدناه.');
      }
      const message = formatOrderWhatsAppMessage(confirmationView, pdfDownloaded);
      if (dispatchWindow) dispatchWindow.location.replace(whatsappUrl(config?.whatsappPhone, message));
    } catch(err) { dispatchWindow?.close(); setError(err instanceof Error ? err.message : 'تعذر إرسال الطلب. حاول مرة أخرى.'); }
  };
  if (confirmation) {
    const waText = formatOrderWhatsAppMessage(confirmation, !pdfError);
    const stageLabel = stages.find((stage) => stage.id === confirmation.status)?.label ?? 'تم استلام الطلب';
    const printReceipt = () => {
      void downloadOrderPdf(confirmation).then(() => setPdfError('')).catch(() => {
        setPdfError('تعذر تنزيل PDF تلقائياً. يمكنك المحاولة مرة أخرى أو طباعة نسخة بديلة.');
        const win = window.open('','_blank');
        if(win){win.document.write(receiptHtml);win.document.close();}
      });
    };
    return <AppShell><main className="arabic mx-auto max-w-3xl px-5 py-12 md:py-16">
      <div className="text-center"><div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#dce6d9] text-[#416247]"><Check size={38} /></div><p className="mt-6 text-sm text-[#a87943]">تم استلام طلبك</p><h1 className="mt-2 text-4xl font-semibold text-[#203b5e]">شكراً لاختيارك سكنى.</h1><p className="mt-4 text-[#70685e]">رقم الطلب <b dir="ltr">{confirmation.orderId}</b></p><p className="mt-2 text-xl font-semibold">{money(confirmation.grandTotalJod)}</p></div>
      <section className="mt-8 rounded-2xl border border-[#ded4c3] bg-[#fbf8f1] p-5 md:p-7" aria-labelledby="confirmed-order-summary">
        <div className="flex flex-wrap items-start justify-between gap-3"><h2 id="confirmed-order-summary" className="text-xl font-semibold">ملخص الطلب</h2><span className="rounded-full bg-[#e8ddcb] px-3 py-1 text-sm">{stageLabel}</span></div>
        <p className="mt-3 text-sm text-[#5e594f]">طريقة الدفع: {confirmation.paymentMethod === 'cliq' ? 'كليك' : 'كاش عند الاستلام'}{confirmation.cliqReference ? ` · مرجع ${confirmation.cliqReference}` : ''}</p>
        {confirmation.roomDimensions && <p className="mt-2 text-sm text-[#5e594f]">قياسات الغرفة: {confirmation.roomDimensions.lengthCm} × {confirmation.roomDimensions.widthCm} × {confirmation.roomDimensions.heightCm} سم</p>}
        {(confirmation.roomPhotoThumbnail || confirmation.roomPhotoUrl) && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-[#ded4c3] bg-white p-3">
          {isSafeRoomThumbnail(confirmation.roomPhotoThumbnail) && <img src={confirmation.roomPhotoThumbnail} alt="لقطة مساحة الغرفة" className="h-20 w-20 rounded-lg object-cover" />}
          <div className="text-sm"><p className="font-semibold">صورة المساحة محفوظة مع الطلب</p>{safeTemporaryRoomPhotoUrl(confirmation.roomPhotoUrl) && <a href={safeTemporaryRoomPhotoUrl(confirmation.roomPhotoUrl) ?? undefined} target="_blank" rel="noreferrer" className="mt-1 inline-block underline">فتح الصورة الأصلية · الرابط صالح 24 ساعة</a>}</div>
        </div>}
        <div className="mt-4 divide-y divide-[#e6ddcf]">{confirmation.items.map((item,index) => <article key={`${item.productNameAr}-${index}`} className="flex gap-4 py-4">
          {sameOriginImageUrl(item.imageUrl) ? <img src={sameOriginImageUrl(item.imageUrl) ?? undefined} alt={item.productNameAr} className="h-24 w-24 shrink-0 rounded-xl bg-white object-contain" /> : <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-white text-xs text-[#766b5c]">لا توجد صورة</div>}
          <div className="min-w-0 flex-1"><h3 className="font-semibold">{item.productNameAr}</h3><p className="mt-1 text-xs text-[#766b5c]">{item.colorNameAr} · القياسات {item.dimensions.lengthCm} × {item.dimensions.widthCm} × {item.dimensions.heightCm} سم</p>{item.roomDimensions && <p className="mt-1 text-xs text-[#766b5c]">قياسات المساحة لهذه القطعة: {item.roomDimensions.lengthCm} × {item.roomDimensions.widthCm} × {item.roomDimensions.heightCm} سم</p>}<p className="mt-2 text-sm">سعر القطعة: {money(item.priceJod)} × {item.quantity} = <b>{money(item.priceJod * item.quantity)}</b></p>{item.notes?.trim() && <p className="mt-1 text-sm text-[#766b5c]">ملاحظات القطعة: {item.notes}</p>}{safeTemporaryRoomPhotoUrl(item.roomPhotoUrl) && <a href={safeTemporaryRoomPhotoUrl(item.roomPhotoUrl) ?? undefined} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs underline">صورة المساحة المرتبطة بالقطعة</a>}</div>
        </article>)}</div>
        <p className="mt-4 border-t border-[#e6ddcf] pt-4 text-sm">ملاحظات للورشة: {confirmation.notes?.trim() || '—'}</p>
      </section>
      {pdfError && <p role="alert" className="mt-4 rounded-xl bg-[#f5e4df] p-3 text-sm text-[#8e362f]">{pdfError}</p>}
        <div className="mt-6 flex flex-wrap justify-center gap-3"><button onClick={printReceipt} className="inline-flex items-center gap-2 rounded-full bg-[#203b5e] px-5 py-3 text-white"><FileDown size={17} /> تنزيل ملخص الطلب PDF</button><a href={whatsappUrl(config?.whatsappPhone, waText)} target="_blank" rel="noreferrer" className="rounded-full border border-[#c9baa4] px-5 py-3">إكمال الطلب عبر واتساب</a><Link href="/track-order" className="rounded-full border border-[#c9baa4] px-5 py-3">تتبّع الطلب</Link><Link href="/" className="rounded-full border border-[#c9baa4] px-5 py-3">العودة للمعرض</Link></div>
      <p className="mt-5 text-center text-xs text-[#766b5c]">إذا لم يبدأ تنزيل PDF، استخدم زر تنزيل الملخص. أرفق الملف يدوياً في واتساب قبل الإرسال.</p>
    </main></AppShell>;
  }
  return <AppShell><main className="mx-auto max-w-[1250px] px-5 py-12 md:px-10 md:py-16">
    <div className="arabic mb-8"><p className="text-xs font-semibold tracking-widest text-[#a87943]">الخطوة الأخيرة</p><h1 className="mt-2 text-4xl font-semibold text-[#203b5e]">من السلة إلى الورشة.</h1></div>
    <div className="grid items-start gap-8 lg:grid-cols-[1.1fr_.9fr]">
      <section className="arabic rounded-[1.7rem] border border-[#ded4c3] bg-[#fbf8f1] p-5 md:p-7"><h2 className="text-xl font-semibold">قطعك المختارة <span className="text-sm font-normal text-[#766b5c]">({cart.length})</span></h2>
        {cart.length === 0 ? <div className="py-14 text-center"><ShoppingBag className="mx-auto text-[#b7864a]" size={32} /><p className="mt-4">سلتك فارغة حالياً.</p><Link href="/#showroom" className="mt-5 inline-block rounded-full bg-[#203b5e] px-5 py-3 text-white">اكتشف المعرض</Link></div> : <div className="mt-5 divide-y divide-[#e6ddcf]">{liveCart.map(item => <article key={item.key} className="flex gap-4 py-5">
            {sameOriginImageUrl(item.image) ? <img src={sameOriginImageUrl(item.image) ?? undefined} alt={item.nameAr} className="h-24 w-24 shrink-0 rounded-xl bg-white object-contain" /> : <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-white text-xs text-[#766b5c]">لا توجد صورة</div>}<div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><div><h3 className="font-semibold">{item.nameAr}</h3><p className="mt-1 text-xs text-[#766b5c]">{item.colorNameAr} · {item.woodTypeAr}{item.thicknessMm?` · ${item.thicknessMm} ملم`:''}</p></div><button type="button" onClick={() => remove(item.key)} aria-label={`احذف ${item.nameAr}`} className="h-fit rounded-full p-2 text-[#766b5c] hover:bg-[#eee4d4]"><Trash2 size={17} /></button></div>
            <p className="mt-2 text-xs text-[#766b5c]">القياسات: {item.dimensions.lengthCm} × {item.dimensions.widthCm} × {item.dimensions.heightCm} سم</p>
            {item.roomDimensions && <p className="mt-1 text-xs text-[#766b5c]">المساحة المرتبطة: {item.roomDimensions.lengthCm} × {item.roomDimensions.widthCm} × {item.roomDimensions.heightCm} سم</p>}
            {isSafeRoomThumbnail(item.roomPhotoThumbnail) && <img src={item.roomPhotoThumbnail} alt={`لقطة المساحة المرتبطة بـ ${item.nameAr}`} className="mt-2 h-20 w-20 rounded-lg border border-[#e3d9ca] object-cover" />}
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => { setEditingDimensionsKey(item.key); setDimensionDraft(item.dimensions); setDimensionError(''); }} className="rounded-full border border-[#cdbfa8] px-3 py-1.5 text-xs hover:bg-[#eee4d4]">تعديل قياسات القطعة</button>
              <Link href={`/room-planner?cartItem=${encodeURIComponent(item.key)}`} className="rounded-full border border-[#cdbfa8] px-3 py-1.5 text-xs hover:bg-[#eee4d4]">فحصها في مخطط الغرفة</Link>
            </div>
            {editingDimensionsKey === item.key && dimensionDraft && <div className="mt-3 rounded-xl border border-[#d8cdbb] bg-[#f8f4eb] p-3">
              <DimensionFields value={dimensionDraft} onChange={(next) => { setDimensionDraft(next); setDimensionError(''); }} idPrefix={`cart-${item.key}`} maxCm={2000} />
              {dimensionError && <p role="alert" className="mt-2 text-xs text-[#a53932]">{dimensionError}</p>}
              <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => saveCartItemDimensions(item)} className="rounded-full bg-[#203b5e] px-4 py-2 text-xs text-white">احفظ قياسات هذه القطعة</button><button type="button" onClick={() => { setEditingDimensionsKey(null); setDimensionDraft(null); setDimensionError(''); }} className="rounded-full border border-[#cdbfa8] px-4 py-2 text-xs">إلغاء</button></div>
            </div>}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3 rounded-full border border-[#d8cdbb] px-3 py-1.5"><button type="button" onClick={() => updateQuantity(item.key,Math.max(1,item.quantity-1))} aria-label="تقليل الكمية"><Minus size={14} /></button><span>{item.quantity}</span><button type="button" onClick={() => updateQuantity(item.key,Math.min(10,item.quantity+1))} aria-label="زيادة الكمية"><Plus size={14} /></button></div><div className="text-left text-sm"><p>سعر القطعة: <b>{money(item.price)}</b></p><p className="mt-1">مجموع القطعة: <b>{money(item.price*item.quantity)}</b></p></div></div>{item.notes?.trim() && <p className="mt-2 text-xs text-[#766b5c]">ملاحظات القطعة: {item.notes}</p>}</div>
        </article>)}</div>}
      </section>
      <form noValidate onSubmit={complete} className="arabic rounded-[1.7rem] border border-[#ded4c3] bg-[#fbf8f1] p-5 md:p-7">
        <h2 className="text-xl font-semibold">بيانات الطلب</h2>
        {recoveryAttemptKey && isRecovering && <p role="status" data-testid="status-order-recovery" className="mt-3 rounded-xl bg-[#eee4d4] p-3 text-sm">جارٍ التحقق من وجود طلب محفوظ لاستعادة تأكيده…</p>}
        {recoveryAttemptKey && recoveryFailed && <div role="alert" className="mt-3 rounded-xl bg-[#f5e4df] p-3 text-sm text-[#8e362f]"><p>تعذر التحقق من الطلب السابق. أعد المحاولة قبل إرسال طلب جديد.</p><button type="button" data-testid="button-retry-order-recovery" onClick={retryRecovery} className="mt-2 rounded-full border border-[#8e362f] px-4 py-2">إعادة التحقق</button></div>}
        {recoveryAttemptKey && recoveryChecked && !recoveryFailed && <p role="status" className="mt-3 rounded-xl bg-[#eee4d4] p-3 text-sm">لم يُحفظ طلب لهذه المحاولة بعد. يمكنك إكمال الإرسال، وسيُستخدم المرجع نفسه لتجنب إنشاء طلب مكرر.</p>}
        <label className="mt-5 block text-sm">الاسم الثلاثي<input required minLength={6} maxLength={120} value={fullName} onBlur={() => setTouched(current => ({...current,fullName:true}))} onChange={e => { setFullName(e.target.value); setError(''); }} aria-invalid={(submitted||touched.fullName)&&!fullNameValid} aria-describedby={(submitted||touched.fullName)&&!fullNameValid?'checkout-name-error':undefined} placeholder="مثال: محمد أحمد خالد" className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4" /></label>
        {(submitted||touched.fullName)&&!fullNameValid && <p id="checkout-name-error" role="alert" className="mt-2 text-sm text-[#a53932]">{fullNameError}</p>}
        <label className="mt-4 block text-sm">رقم التواصل<input required type="tel" dir="ltr" minLength={8} maxLength={20} value={phone} onBlur={() => setTouched(current => ({...current,phone:true}))} onChange={e => { setPhone(e.target.value); setError(''); }} aria-invalid={(submitted||touched.phone)&&!phoneValid} aria-describedby={(submitted||touched.phone)&&!phoneValid?'checkout-phone-error':undefined} placeholder="+962 7X XXX XXXX" className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4 text-left" /></label>
        {(submitted||touched.phone)&&!phoneValid && <p id="checkout-phone-error" role="alert" className="mt-2 text-sm text-[#a53932]">{phoneError}</p>}
        <fieldset className="mt-5"><legend className="text-sm font-semibold">طريقة الدفع</legend><div className="mt-2 grid grid-cols-2 gap-3">{[['cash','كاش عند الاستلام'],['cliq','كليك']].map(([id,label]) => <label key={id} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 ${payment===id?'border-[#203b5e] bg-[#eee4d4]':'border-[#d8cdbb]'} ${id==='cliq'&&!cliqAvailable?'cursor-not-allowed opacity-50':''}`}><input type="radio" name="payment" value={id} checked={payment===id} disabled={id==='cliq'&&!cliqAvailable} onChange={() => { setPayment(id as 'cash'|'cliq'); setError(''); }} />{label}</label>)}</div>{!cliqAvailable&&<p className="mt-2 text-xs text-[#766b5c]">خيار كليك غير متاح حالياً حتى تُكمل الورشة بيانات الدفع.</p>}</fieldset>
        {payment === 'cliq' && <div className="mt-4 rounded-xl bg-[#eee4d4] p-4 text-sm"><p className="font-semibold">تعليمات كليك</p><p className="mt-2 leading-6">{config?.cliqInstructionsAr || 'ستؤكد الورشة بيانات التحويل بعد استلام الطلب. لا تحول أي مبلغ قبل التأكيد.'}</p>{config?.cliqAlias && <p className="mt-2">الاسم المستعار: <b dir="ltr">{config.cliqAlias}</b></p>}<label className="mt-3 block">رقم مرجع التحويل (اختياري)<input maxLength={120} value={reference} onChange={e => setReference(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-[#cdbfa8] bg-[#fffdf8] px-3" /></label>
          <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[#ad997c] p-3"><Upload size={16} />{receipt?.name || 'إرفاق صورة إيصال كليك (اختياري)'}<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setReceipt(e.target.files?.[0] || null)} className="sr-only" /></label>
        </div>}
        {roomDimensions && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-[#d8cdbb] p-3 text-sm">
          {isSafeRoomThumbnail(roomDimensions.thumbnailDataUrl) && <img src={roomDimensions.thumbnailDataUrl} alt="لقطة مساحة الغرفة" className="h-20 w-20 rounded-lg object-cover" />}
          <div><p>قياسات الغرفة المرفقة: {roomDimensions.lengthCm} × {roomDimensions.widthCm} × {roomDimensions.heightCm} سم</p><p className="mt-1 text-xs text-[#766b5c]">{roomDimensions.photoPath ? 'صورة الغرفة محفوظة مع بيانات الطلب.' : 'لا توجد صورة مرفقة؛ يمكنك الإكمال بالقياسات فقط.'}</p></div>
        </div>}
        <label className="mt-4 block text-sm">ملاحظات للورشة<textarea maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} rows={3} className="mt-2 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] p-3" placeholder="أي تفاصيل إضافية تساعدنا في تنفيذ طلبك" /></label>
        <div className="mt-6 border-t border-[#e3d9ca] pt-5"><div className="flex justify-between text-sm"><span>المجموع التقديري</span><b className="text-lg">{money(total)}</b></div><p className="mt-2 text-xs leading-5 text-[#766b5c]">السعر النهائي يؤكد بعد مراجعة قياسات وتفاصيل القطعة من الورشة.</p></div>
        {stockProblems&&<p role="alert" className="mt-4 rounded-xl bg-[#f5e4df] p-3 text-sm text-[#8e362f]">تغيّر توفر قطعة في السلة أو نفدت كميتها. أزل القطعة أو عدّل الكمية قبل إرسال الطلب.</p>}
        {error && <p role="alert" className="mt-4 text-sm text-[#a53932]">{error}</p>}
        <p className="mt-4 text-xs leading-6 text-[#766b5c]">عند التأكيد تُحفظ بياناتك لمعالجة الطلب، ويُفتح واتساب بملخصه لتختار إرساله. أرفق PDF يدوياً؛ لا يمكن للموقع إرساله تلقائياً من حسابك.</p>
        <button disabled={createOrder.isPending || upload.isPending || recoveryBlocked || !cart.length || stockProblems || !formReady} className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-[#203b5e] px-5 py-4 font-semibold text-white hover:bg-[#2e5077] disabled:opacity-50">{createOrder.isPending || upload.isPending || isRecovering ? <LoaderCircle size={18} className="animate-spin" /> : <Check size={18} />} {recoveryBlocked ? 'جارٍ التحقق من الطلب السابق…' : createOrder.isPending || upload.isPending ? 'جارٍ حفظ الطلب…' : 'أرسل الطلب إلى الورشة'}</button>
      </form>
    </div>
  </main></AppShell>;
}
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch] || ch)); }
function buildOrderReceiptHtml(order: OrderConfirmationView) {
  const roomThumbnail = isSafeRoomThumbnail(order.roomPhotoThumbnail)
    ? `<img class="room-photo" src="${order.roomPhotoThumbnail}" alt="لقطة مساحة الغرفة">`
    : '';
  const roomPhotoUrl = safeTemporaryRoomPhotoUrl(order.roomPhotoUrl);
  return `<html dir="rtl"><meta charset="utf-8"><title>طلب سكنى ${escapeHtml(order.orderId)}</title><style>body{font-family:Arial,sans-serif;color:#203b5e;padding:40px;max-width:800px;margin:auto}h1{border-bottom:2px solid #c99a61;padding-bottom:14px}.line{padding:14px 0;border-bottom:1px solid #ddd;display:flex;gap:16px;justify-content:space-between}.line img{width:110px;height:110px;object-fit:contain;background:#fff}.room-photo{width:220px;height:150px;object-fit:contain;background:#fff;border:1px solid #ddd;border-radius:8px}small{color:#666}footer{margin-top:28px}</style><h1>سكنى هوم · ملخص الطلب</h1><p>رقم الطلب: ${escapeHtml(order.orderId)}</p><p>الاسم الثلاثي: ${escapeHtml(order.fullName)}</p><p>رقم التواصل: ${escapeHtml(order.phone)}</p><p>طريقة الدفع: ${order.paymentMethod === 'cliq' ? 'كليك' : 'كاش عند الاستلام'}</p>${order.roomDimensions ? `<p>قياسات الغرفة: ${order.roomDimensions.lengthCm} × ${order.roomDimensions.widthCm} × ${order.roomDimensions.heightCm} سم</p>` : ''}${roomThumbnail}<p>${roomPhotoUrl ? `<a href="${escapeHtml(roomPhotoUrl)}" target="_blank" rel="noopener">فتح صورة الغرفة الأصلية · رابط مؤقت 24 ساعة</a>` : order.roomPhotoUrl ? 'تعذر تجهيز رابط الصورة الأصلية؛ اللقطة المصغرة مرفقة.' : 'لا توجد صورة مساحة مرفقة.'}</p>${order.items.map(item => { const image = sameOriginImageUrl(item.imageUrl); const spacePhoto = safeTemporaryRoomPhotoUrl(item.roomPhotoUrl); return `<div class="line">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(item.productNameAr)}">` : ''}<span><b>${escapeHtml(item.productNameAr)}</b><br><small>${escapeHtml(item.colorNameAr)} · سماكة ${item.thicknessMm ? `${item.thicknessMm} ملم` : 'حسب تحديد الورشة'} · القياسات ${item.dimensions.lengthCm} × ${item.dimensions.widthCm} × ${item.dimensions.heightCm} سم · عدد ${item.quantity}${item.roomDimensions ? `<br>قياسات المساحة المرتبطة: ${item.roomDimensions.lengthCm} × ${item.roomDimensions.widthCm} × ${item.roomDimensions.heightCm} سم` : ''}<br>سعر القطعة ${money(item.priceJod)} · مجموع القطعة ${money(item.priceJod * item.quantity)}<br>ملاحظات القطعة: ${escapeHtml(item.notes || '—')}${spacePhoto ? `<br><a href="${escapeHtml(spacePhoto)}" target="_blank" rel="noopener">فتح صورة المساحة المرتبطة</a>` : ''}</small></span></div>`; }).join('')}<h2>المجموع الكلي: ${money(order.grandTotalJod)}</h2><p>ملاحظات للورشة: ${escapeHtml(order.notes || '—')}</p><footer>سكنى هوم · عمّان، الأردن</footer><script>window.print()</script></html>`;
}

function TrackingPage() {
  const mutation = useGetOrderTracking();
  const [submitted,setSubmitted] = useState<{orderId:string;phone:string}|null>(null);
  const [orderId,setOrderId] = useState(''); const [phone,setPhone] = useState('');
  const [formError,setFormError] = useState('');
  const lookup = (e: FormEvent) => { e.preventDefault(); setFormError(''); if(!/^(SK[1-9]\d{0,8}|SK-[A-F0-9]{20})$/i.test(orderId.trim()) || !/^\+?[0-9][0-9 ()-]{7,18}$/.test(phone.trim())) { setFormError('أدخل رقم الطلب مثل SK1 ورقم الهاتف الصحيح.'); return; } const data={orderId:orderId.trim().slice(0,48),phone:phone.trim()}; setSubmitted(data); mutation.mutate({data}); };
  const {mutate:refreshTracking} = mutation;
  useEffect(() => {
    if (!submitted) return;
    const timer = window.setInterval(() => { if (!document.hidden) refreshTracking({data:submitted}); }, 30000);
    return () => window.clearInterval(timer);
  }, [submitted,refreshTracking]);
  const active = mutation.data ? stages.findIndex(s=>s.id===mutation.data.currentStage) : -1;
  return <AppShell><main className="arabic mx-auto min-h-[65vh] max-w-4xl px-5 py-14 md:px-10 md:py-20">
    <p className="text-xs font-semibold tracking-widest text-[#a87943]">رحلة قطعتك</p><h1 className="mt-3 text-4xl font-semibold text-[#203b5e]">من الورشة إلى بابك.</h1><p className="mt-3 leading-8 text-[#72695e]">أدخل رقم الطلب ورقم الهاتف المستخدم عند الشراء لمتابعة آخر تحديث. يتجدد التتبع تلقائياً كل 30 ثانية.</p>
    <form onSubmit={lookup} className="mt-8 grid gap-4 rounded-[1.7rem] border border-[#ded4c3] bg-[#fbf8f1] p-6 md:grid-cols-[1fr_1fr_auto] md:items-end md:p-8">
      <label className="text-sm">رقم الطلب<input required minLength={3} maxLength={48} value={orderId} onChange={e=>setOrderId(e.target.value)} placeholder="SK1" className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4" /></label>
      <label className="text-sm">رقم الهاتف<input required type="tel" dir="ltr" minLength={8} maxLength={20} value={phone} onChange={e=>setPhone(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4 text-left" /></label>
      <button disabled={mutation.isPending} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#203b5e] px-6 text-white disabled:opacity-50">{mutation.isPending?<LoaderCircle className="animate-spin" size={17}/>:<Search size={17}/>} تتبّع</button>
    </form>
    {formError && <p role="alert" className="mt-4 text-sm text-[#a53932]">{formError}</p>}
    {mutation.isError && <p role="alert" className="mt-4 rounded-xl bg-[#f5e4df] p-4 text-sm text-[#8e362f]">لم نعثر على طلب بهذه البيانات. تأكد من الرقمين وحاول مجدداً.</p>}
    {mutation.data && <section aria-live="polite" className="mt-8 rounded-[1.7rem] border border-[#ded4c3] bg-[#fbf8f1] p-6 md:p-9">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs text-[#a87943]">طلب رقم</p><h2 dir="ltr" className="mt-1 text-xl font-semibold text-[#203b5e]">{mutation.data.orderId}</h2></div><p className="text-xs text-[#766b5c]">آخر تحديث: {new Date(mutation.data.updatedAt).toLocaleString('ar-JO')}</p></div>
      <ol className="mt-8 space-y-0">{stages.map((stage,index) => <li key={stage.id} className="relative flex gap-4 pb-7 last:pb-0"><div className="flex w-8 shrink-0 flex-col items-center"><span className={`z-10 flex h-8 w-8 items-center justify-center rounded-full border ${index<=active?'border-[#203b5e] bg-[#203b5e] text-white':'border-[#cfc2af] bg-[#f8f4eb] text-[#9b907f]'}`}>{index<active?<Check size={15}/>:index+1}</span>{index<stages.length-1 && <span className={`absolute mt-8 h-full w-px ${index<active?'bg-[#203b5e]':'bg-[#ded4c3]'}`} />}</div><span className={`pt-1 ${index===active?'font-semibold text-[#203b5e]':'text-[#766b5c]'}`}>{stage.label}{index===active&&<span className="mr-3 rounded-full bg-[#e8ddcb] px-2 py-1 text-[10px]">المرحلة الحالية</span>}</span></li>)}</ol>
    </section>}
  </main></AppShell>;
}

function AdminPortal() {
  const [authenticated,setAuthenticated] = useState(false); const [authLoading,setAuthLoading] = useState(true);
  const [email,setEmail] = useState(''); const [password,setPassword] = useState(''); const [authError,setAuthError] = useState('');
  const [authSubmitting,setAuthSubmitting] = useState(false);
  const [tab,setTab] = useState<'orders'|'products'|'settings'>('orders');
  const queryClient = useQueryClient();
  useEffect(() => {
    let active = true;
    void fetch('/api/admin/session',{credentials:'same-origin',cache:'no-store'})
      .then(response=>{if(active)setAuthenticated(response.ok);})
      .catch(()=>{if(active)setAuthenticated(false);})
      .finally(()=>{if(active)setAuthLoading(false);});
    return () => { active = false; };
  },[]);
  const signIn = async (e: FormEvent) => {
    e.preventDefault(); setAuthError(''); setAuthSubmitting(true);
    try {
      const response = await fetch('/api/admin/login',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:email.trim(),password}),
      });
      if (!response.ok) throw new Error(response.status===503?'إعدادات دخول الإدارة غير مكتملة حالياً.':'تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.');
      setPassword(''); setAuthenticated(true);
    } catch(err) {
      setAuthError(err instanceof Error?err.message:'تعذر تسجيل الدخول. حاول مجدداً.');
    } finally { setAuthSubmitting(false); }
  };
  const signOut = async () => {
    try { await fetch('/api/admin/logout',{method:'POST',credentials:'same-origin'}); }
    finally { setAuthenticated(false); setPassword(''); queryClient.clear(); }
  };
  return <div dir="rtl" className="min-h-[100dvh] bg-[#f1ede5]">
    <header className="flex items-center justify-between border-b border-[#d8d0c2] bg-[#203b5e] px-5 py-4 text-white md:px-8"><Link href="/" className="flex items-center gap-3"><img src={`${ASSET}sukna-logo.webp`} alt="" className="h-10 w-10 rounded-full" /><span className="arabic"><b className="block">بوابة الورشة</b><small className="text-[#d6c7ac]">Sukna workshop portal</small></span></Link>{authenticated&&<button onClick={()=>void signOut()} className="arabic rounded-full border border-white/30 px-4 py-2 text-sm hover:bg-white/10">تسجيل الخروج</button>}</header>
    {authenticated ? <AdminDashboardPage authenticated={authenticated} tab={tab} setTab={setTab} /> : <main className="arabic mx-auto flex min-h-[75vh] max-w-lg items-center px-5 py-12"><form onSubmit={signIn} className="w-full rounded-[1.7rem] border border-[#ded4c3] bg-[#fbf8f1] p-7 shadow-sm md:p-10"><div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e8ddcb] text-[#203b5e]"><LockKeyhole /></div><h1 className="mt-6 text-3xl font-semibold text-[#203b5e]">مساحة فريق سكنى</h1><p className="mt-2 text-sm leading-7 text-[#766b5c]">سجّل الدخول لمتابعة الطلبات وإدارة المعرض وإعدادات الورشة.</p>
      {authLoading && <div className="mt-5 h-12 animate-pulse rounded-xl bg-[#e8ddcb]" />}
      <label className="mt-6 block text-sm">البريد الإلكتروني<input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4" /></label>
      <label className="mt-4 block text-sm">كلمة المرور<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4" /></label>
      {authError&&<p role="alert" className="mt-3 text-sm text-[#a53932]">{authError}</p>}
      <button disabled={authLoading||authSubmitting} className="mt-6 w-full rounded-full bg-[#203b5e] px-5 py-3.5 font-semibold text-white disabled:opacity-50">{authSubmitting?'جارٍ التحقق…':'دخول آمن'}</button>
    </form></main>}
    <div className="border-t border-[#d8d0c2] py-4 text-center text-xs text-[#71695e]">Developer: Hammam Alhawamdeh | 0781764789 | جميع الحقوق محفوظة © 2026</div>
  </div>;
}

function AdminDashboardPage({authenticated,tab,setTab}: {authenticated:boolean;tab:'orders'|'products'|'settings';setTab:(tab:'orders'|'products'|'settings')=>void}) {
  const qc = useQueryClient();
  const health = useHealthCheck({query:{queryKey:getHealthCheckQueryKey(),refetchInterval:60000}});
  const dashboard = useGetAdminDashboard({query:{enabled:authenticated,queryKey:getGetAdminDashboardQueryKey(),refetchInterval:30000}});
  const currentCycle = useGetCurrentOrderCycle({query:{enabled:authenticated,queryKey:getGetCurrentOrderCycleQueryKey(),refetchInterval:30000}});
  const archiveList = useListAdminOrderArchives({query:{enabled:authenticated,queryKey:getListAdminOrderArchivesQueryKey()}});
  const orders = useListAdminOrders(undefined,{query:{enabled:authenticated,queryKey:getListAdminOrdersQueryKey(),refetchInterval:20000}});
  const products = useListAdminProducts({query:{enabled:authenticated,queryKey:getListAdminProductsQueryKey(),refetchInterval:20000}});
  const settings = useGetAdminSettings({query:{enabled:authenticated,queryKey:getGetAdminSettingsQueryKey(),refetchInterval:30000}});
  const updateStage = useUpdateOrderStage();
  const createProduct = useCreateProduct(); const updateProduct = useUpdateProduct(); const deleteProduct = useDeleteProduct();
  const transferCatalogMutation = useTransferApprovedCatalog();
  const previewCycleArchive = usePreviewOrderCycleArchive();
  const archiveCycle = useArchiveOrderCycle();
  const updateSettings = useUpdateAdminSettings();
  const [editing,setEditing] = useState<Product | null>(null); const [showForm,setShowForm] = useState(false);
  const [notice,setNotice] = useState(''); const [stageFilter,setStageFilter] = useState('');
  const [archivePreview,setArchivePreview] = useState<OrderCycleArchivePreview|null>(null);
  const [form,setForm] = useState<ProductInput>({
    slug:'',nameAr:'',category:'beds',descriptionAr:'',basePriceJod:0,discountPercent:0,stockQuantity:null,standardDimensions:'200 × 160 × 45 سم',woodTypeAr:'خشب MDF',thicknessMm:18,thicknessOptionsMm:[18,25],available:true,visible:true,featured:false,swatches:[],
  });
  const [shopForm,setShopForm] = useState<ShopSettingsInput>({whatsappPhone:DEFAULT_WHATSAPP_PHONE,cliqAlias:'',cliqInstructionsAr:'',deliveryLeadTimeAr:''});
  useEffect(()=>{if(settings.data) setShopForm(settings.data);},[settings.data]);
  const orderParams = useMemo(()=>stageFilter?{stage:stageFilter as OrderStage}:undefined,[stageFilter]);
   const filteredOrders = useListAdminOrders(orderParams,{query:{enabled:authenticated,queryKey:getListAdminOrdersQueryKey(orderParams),refetchInterval:20000}});
  const invalidateProducts = () => { void qc.invalidateQueries({queryKey:getListAdminProductsQueryKey()}); void qc.invalidateQueries({queryKey:getListProductsQueryKey()}); void qc.invalidateQueries({queryKey:getGetShowroomSummaryQueryKey()}); };
  const editProduct = (p: Product) => { setEditing(p); setForm({...p,images:p.images,swatches:p.swatches}); setShowForm(true); };
  const saveProduct = async (e: FormEvent, swatches: ProductInput['swatches'], thicknessOptionsMm: number[]) => {
    e.preventDefault(); setNotice('');
    const payload: ProductInput = {...form,swatches,thicknessOptionsMm,thicknessMm:thicknessOptionsMm[0]??null,slug:form.slug.trim().toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-'),nameAr:form.nameAr.trim(),basePriceJod:Number(form.basePriceJod),discountPercent:Number(form.discountPercent||0),stockQuantity:form.stockQuantity===null||form.stockQuantity===undefined?null:Number(form.stockQuantity)};
    try { if(editing) await updateProduct.mutateAsync({productId:editing.id,data:payload}); else await createProduct.mutateAsync({data:payload}); invalidateProducts(); setShowForm(false); setEditing(null); setNotice('تم حفظ بيانات القطعة.'); }
    catch { setNotice('تعذر الحفظ. تحقق من البيانات والصلاحيات.'); }
  };
  const removeProduct = async (p:Product) => { if(!window.confirm(`حذف ${p.nameAr} من المعرض؟`)) return; try { await deleteProduct.mutateAsync({productId:p.id}); invalidateProducts(); setNotice('تم حذف القطعة.'); } catch { setNotice('تعذر حذف القطعة.'); } };
  const toggleVisibility = async (p:Product) => { try { await updateProduct.mutateAsync({productId:p.id,data:{visible:!p.visible}}); invalidateProducts(); setNotice(p.visible?'تم إخفاء القطعة من المعرض.':'تم إظهار القطعة في المعرض.'); } catch { setNotice('تعذر تحديث ظهور القطعة.'); } };
  const transferApprovedCatalog = async () => {
    if (!window.confirm('سيضيف هذا الإجراء المنتجات الثلاثة وصورها وألوانها الناقصة فقط، ولن يحذف أو يستبدل أي منتج موجود. متابعة؟')) return;
    setNotice('');
    try {
      const result = await transferCatalogMutation.mutateAsync({ data: { confirm: true } });
      invalidateProducts();
      setNotice(result.insertedProducts.length
        ? `تمت إضافة ${result.insertedProducts.length} منتجات. المنتجات الموجودة مسبقاً: ${result.skippedProductIds.length}.`
        : 'المنتجات الثلاثة موجودة مسبقاً؛ لم يتم استبدال أي بيانات.');
    } catch {
      setNotice('تعذر نقل المنتجات. لم تُستبدل بيانات الكتالوج؛ تحقق من مساحة الصور وحاول مجدداً.');
    }
  };
  const setStage = async(orderId:string,stage:OrderStage) => { try { await updateStage.mutateAsync({orderId,data:{stage}}); void qc.invalidateQueries({queryKey:getListAdminOrdersQueryKey()}); void qc.invalidateQueries({queryKey:getGetAdminDashboardQueryKey()}); void qc.invalidateQueries({queryKey:getGetCurrentOrderCycleQueryKey()}); setNotice('تم تحديث مرحلة الطلب.'); } catch { setNotice('تعذر تحديث المرحلة.'); } };
  const saveSettings = async(e:FormEvent) => {e.preventDefault();try{await updateSettings.mutateAsync({data:{...shopForm,cliqAlias:shopForm.cliqAlias.trim(),cliqInstructionsAr:shopForm.cliqInstructionsAr.trim()}});await Promise.all([qc.invalidateQueries({queryKey:getGetAdminSettingsQueryKey()}),qc.invalidateQueries({queryKey:getGetPublicConfigQueryKey()})]);setNotice('تم حفظ إعدادات الورشة.');}catch{setNotice('تعذر حفظ الإعدادات.');}};
  const requestArchivePreview = async () => {
    setNotice('');
    try {
      const result = await previewCycleArchive.mutateAsync();
      setArchivePreview(result);
    } catch {
      setNotice('تعذر تجهيز معاينة الأرشفة. حاول مرة أخرى.');
    }
  };
  const confirmArchive = async () => {
    if (!archivePreview) return;
    const message = `ستُحفظ أولاً نسخة إدارية من ${archivePreview.orderCount} طلباً بقيمة ${money(archivePreview.grossTotalJod)}، ثم يبدأ العداد من SK1. الطلبات السابقة ستبقى في أرشيف الإدارة ولن تظهر في التتبع العام. هل تريد المتابعة؟`;
    if (!window.confirm(message)) return;
    setNotice('');
    try {
      await archiveCycle.mutateAsync({data:{
        cycleId:archivePreview.cycleId,
        snapshotToken:archivePreview.snapshotToken,
        confirm:true,
      }});
      setArchivePreview(null);
      await Promise.all([
        qc.invalidateQueries({queryKey:getGetCurrentOrderCycleQueryKey()}),
        qc.invalidateQueries({queryKey:getGetAdminDashboardQueryKey()}),
        qc.invalidateQueries({queryKey:getListAdminOrdersQueryKey()}),
        qc.invalidateQueries({queryKey:getListAdminOrderArchivesQueryKey()}),
      ]);
      setNotice('أُرشفت الدورة وحُفظ التقرير. بدأ العداد الجديد من SK1؛ التقرير متاح في قائمة الأرشيف أدناه.');
    } catch {
      setNotice('لم تتغير الدورة. ربما وصل طلب جديد بعد المعاينة؛ حدّث المعاينة وحاول مجدداً.');
      setArchivePreview(null);
    }
  };
  const pending = createProduct.isPending||updateProduct.isPending||deleteProduct.isPending||updateSettings.isPending||updateStage.isPending||transferCatalogMutation.isPending||archiveCycle.isPending;
  return <main className="mx-auto max-w-[1480px] px-4 py-7 md:px-8 md:py-10">
    <div className="arabic flex flex-wrap items-end justify-between gap-5"><div><p className="text-xs font-semibold tracking-widest text-[#a87943]">إدارة العمليات</p><h1 className="mt-2 text-3xl font-semibold text-[#203b5e] md:text-4xl">صباح الخير، أهل الورشة.</h1><p className="mt-2 text-xs text-[#766b5c]">حالة الاتصال: {health.isLoading?'جارٍ الفحص':health.isError?'غير متصل':'متصل'} · تحديث تلقائي كل 20 ثانية</p></div><button onClick={()=>{setEditing(null);setForm({slug:'',nameAr:'',category:'beds',descriptionAr:'',basePriceJod:0,discountPercent:0,stockQuantity:null,standardDimensions:'200 × 160 × 45 سم',woodTypeAr:'خشب MDF',thicknessMm:18,thicknessOptionsMm:[18,25],available:true,visible:true,featured:false,swatches:[]});setShowForm(true);}} className="inline-flex items-center gap-2 rounded-full bg-[#203b5e] px-5 py-3 text-sm text-white"><Plus size={17}/> قطعة جديدة</button></div>
    {notice&&<p role="status" className="arabic mt-5 rounded-xl bg-[#e2eadf] p-3 text-sm text-[#416247]">{notice}</p>}
    <div className="mt-7 grid gap-3 sm:grid-cols-3">{[['إجمالي الطلبات',dashboard.data?.totalOrders],['بانتظار الإجراء',dashboard.data?.pendingOrders],['قطع المعرض',dashboard.data?.totalProducts]].map(([label,value])=><div key={label} className="arabic rounded-2xl border border-[#dbd2c4] bg-[#fbf8f1] p-5"><p className="text-sm text-[#766b5c]">{label}</p><p className="mt-2 text-3xl font-semibold text-[#203b5e]">{dashboard.isLoading?'—':value ?? '—'}</p></div>)}</div>
    <nav className="arabic mt-7 flex gap-2 overflow-x-auto border-b border-[#d8d0c2]" aria-label="أقسام الورشة">{[['orders','الطلبات'],['products','المنتجات'],['settings','إعدادات الورشة']].map(([id,label])=><button key={id} onClick={()=>setTab(id as typeof tab)} aria-pressed={tab===id} className={`shrink-0 border-b-2 px-5 py-3 text-sm ${tab===id?'border-[#203b5e] font-semibold text-[#203b5e]':'border-transparent text-[#766b5c]'}`}>{label}</button>)}</nav>
    {tab==='orders'&&<section className="mt-6">
      <div className="arabic mb-6 rounded-2xl border border-[#dbd2c4] bg-[#fbf8f1] p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div><h2 className="text-xl font-semibold">ملخص الدورة الحالية</h2><p className="mt-1 text-xs text-[#766b5c]">الشهر محسوب حسب توقيت عمّان. الأرشفة يدوية ولا تحذف الطلبات.</p></div>
          <button type="button" onClick={()=>void requestArchivePreview()} disabled={previewCycleArchive.isPending||archiveCycle.isPending} className="rounded-full border border-[#b9986d] bg-white px-4 py-2.5 text-sm text-[#203b5e] shadow-sm hover:shadow-md disabled:opacity-50">{previewCycleArchive.isPending?'جارٍ إعداد المعاينة…':'معاينة أرشفة الدورة'}</button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['طلبات الدورة',currentCycle.data?.orderCount],
            ['إجمالي الدورة',currentCycle.data?money(currentCycle.data.grossTotalJod):'—'],
            ['طلبات هذا الشهر',currentCycle.data?.monthOrderCount],
            ['إجمالي هذا الشهر',currentCycle.data?money(currentCycle.data.monthTotalJod):'—'],
          ].map(([label,value])=><div key={label} className="rounded-xl border border-[#e5dccf] bg-white/70 p-4"><p className="text-xs text-[#766b5c]">{label}</p><b className="mt-1 block text-xl text-[#203b5e]">{currentCycle.isLoading?'—':value??'—'}</b></div>)}
        </div>
        {currentCycle.data&&<p className="mt-3 text-xs text-[#766b5c]">من {new Date(currentCycle.data.startedAt).toLocaleDateString('ar-JO',{timeZone:'Asia/Amman'})} · قيد التنفيذ: {currentCycle.data.pendingCount} · تم التسليم: {currentCycle.data.deliveredCount}</p>}
        {archivePreview&&<div className="mt-5 rounded-xl border border-[#cdbfa8] bg-[#f4eddf] p-4" role="region" aria-label="معاينة أرشفة الدورة">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">راجع قبل الأرشفة</h3><p className="mt-1 text-xs leading-5 text-[#635c51]">سيُحفظ تقرير خاص بالإدارة أولاً. بعد نجاح الحفظ فقط يبدأ رقم العرض من SK1، وتبقى بيانات الطلبات محفوظة.</p></div><button type="button" onClick={()=>setArchivePreview(null)} className="rounded-lg border border-[#c9baa4] px-3 py-1.5 text-xs">إلغاء المعاينة</button></div>
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4"><p>الطلبات: <b>{archivePreview.orderCount}</b></p><p>الإجمالي: <b>{money(archivePreview.grossTotalJod)}</b></p><p>قيد التنفيذ: <b>{archivePreview.pendingCount}</b></p><p>تم التسليم: <b>{archivePreview.deliveredCount}</b></p></div>
          <div className="mt-3 flex flex-wrap gap-2">{archivePreview.stageCounts.map(item=><span key={item.stage} className="rounded-full bg-white px-3 py-1 text-xs">{stages.find(stage=>stage.id===item.stage)?.label}: {item.count}</span>)}</div>
          <button type="button" onClick={()=>void confirmArchive()} disabled={archiveCycle.isPending} className="mt-4 rounded-full bg-[#8e362f] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{archiveCycle.isPending?'جارٍ حفظ التقرير…':'أرشف الدورة وابدأ من SK1'}</button>
        </div>}
        <div className="mt-5 border-t border-[#e5dccf] pt-4">
          <h3 className="text-sm font-semibold">تقارير الدورات المؤرشفة · إدارة فقط</h3>
          {archiveList.isLoading?<p className="mt-2 text-xs text-[#766b5c]">جارٍ تحميل الأرشيف…</p>:archiveList.isError?<p role="alert" className="mt-2 text-xs text-[#8e362f]">تعذر تحميل تقارير الأرشيف.</p>:!archiveList.data?.length?<p className="mt-2 text-xs text-[#766b5c]">لا توجد دورات مؤرشفة بعد.</p>:<div className="mt-3 grid gap-2 md:grid-cols-2">{archiveList.data.map(archive=><div key={archive.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5dccf] bg-white/70 p-3 text-xs"><span>{new Date(archive.archivedAt).toLocaleDateString('ar-JO',{timeZone:'Asia/Amman'})} · {archive.orderCount} طلب · {money(archive.grossTotalJod)}</span><a href={archive.downloadUrl} className="inline-flex items-center gap-1 rounded-full border border-[#cfc2af] px-3 py-1.5 text-[#203b5e] hover:bg-[#f4eddf]"><FileDown size={14}/> تنزيل التقرير</a></div>)}</div>}
        </div>
      </div>
      <div className="arabic mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">طلبات الورشة</h2><label className="text-sm">تصفية المرحلة <select value={stageFilter} onChange={e=>setStageFilter(e.target.value)} className="mr-2 rounded-lg border border-[#d8cdbb] bg-[#fbf8f1] p-2"><option value="">كل المراحل</option>{stages.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label></div>
      {(orders.isLoading||filteredOrders.isLoading)?<AdminSkeleton/>:filteredOrders.isError?<Retry onRetry={()=>void filteredOrders.refetch()}/>:!filteredOrders.data?.length?<div className="arabic rounded-2xl border border-dashed border-[#c9baa4] p-10 text-center text-[#766b5c]">لا توجد طلبات في هذه المرحلة.</div>:<div className="grid gap-4">{filteredOrders.data.map(order=><AdminOrderCard key={order.orderId} order={order} onStage={setStage}/>)}</div>}
    </section>}
    {tab==='products'&&<section className="mt-6"><div className="arabic mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">كتالوج المنتجات</h2><div className="flex flex-wrap items-center gap-3"><span className="text-sm text-[#766b5c]">{products.data?.length||0} قطعة</span><button type="button" onClick={()=>void transferApprovedCatalog()} disabled={pending} className="rounded-full border border-[#b9986d] bg-[#f8f4eb] px-4 py-2.5 text-sm text-[#203b5e] hover:bg-[#eee4d4] disabled:opacity-50">{transferCatalogMutation.isPending?'جارٍ نقل المنتجات…':'نقل منتجات المعاينة'}</button></div></div>
       {products.isLoading?<AdminSkeleton/>:products.isError?<Retry onRetry={()=>void products.refetch()}/>:<>
         <div className="arabic grid gap-3 md:hidden">{products.data?.map(p=><article key={p.id} className="rounded-2xl border border-[#dbd2c4] bg-[#fbf8f1] p-4"><div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold">{p.nameAr}</h3><p className="mt-1 text-xs text-[#766b5c]">{categories.find(c=>c.id===p.category)?.label}</p></div><span className={`rounded-full px-3 py-1 text-xs ${p.visible?'bg-[#e2eadf] text-[#416247]':'bg-[#eee8dd] text-[#766b5c]'}`}>{p.visible?'ظاهر':'مخفي'}</span></div><div className="mt-3 flex flex-wrap items-baseline gap-2"><b>{money(discountedPrice(p))}</b>{(p.discountPercent??0)>0&&<><del className="text-xs text-[#766b5c]">{money(p.basePriceJod)}</del><span className="text-xs text-[#9a463b]">خصم {p.discountPercent}%</span></>}</div><p className="mt-2 text-xs text-[#766b5c]">{p.available?'متاح للطلب':'موقوف'} · {p.stockQuantity===null?'حسب الطلب':`المخزون ${p.stockQuantity}`}</p><div className="mt-4 flex flex-wrap gap-2"><button onClick={()=>editProduct(p)} className="rounded-lg border border-[#cfc2af] px-3 py-2">تعديل</button><button onClick={()=>void toggleVisibility(p)} className="rounded-lg border border-[#cfc2af] px-3 py-2" aria-pressed={p.visible}>{p.visible?'إخفاء':'إظهار'}</button><button onClick={()=>void removeProduct(p)} className="rounded-lg border border-[#ddc1b8] px-3 py-2 text-[#8e362f]">حذف</button></div></article>)}</div>
         <div className="hidden overflow-x-auto rounded-2xl border border-[#dbd2c4] bg-[#fbf8f1] md:block"><table className="arabic w-full min-w-[850px] text-right text-sm"><thead className="bg-[#e8ddcb]"><tr>{['القطعة','الفئة','السعر','التوفر والمخزون','الظهور','إجراءات'].map(x=><th key={x} className="p-4">{x}</th>)}</tr></thead><tbody>{products.data?.map(p=><tr key={p.id} className="border-t border-[#e5dccf]"><td className="p-4 font-semibold">{p.nameAr}<small className="mt-1 block font-normal text-[#766b5c]">{p.slug}</small></td><td className="p-4">{categories.find(c=>c.id===p.category)?.label}</td><td className="p-4"><b>{money(discountedPrice(p))}</b>{(p.discountPercent??0)>0&&<small className="mt-1 block text-[#9a463b]">خصم {p.discountPercent}% · قبل الخصم {money(p.basePriceJod)}</small>}</td><td className="p-4">{p.available?'متاح للطلب':'موقوف'}<small className="mt-1 block text-[#766b5c]">{p.stockQuantity===null?'حسب الطلب':`المخزون ${p.stockQuantity}`}</small></td><td className="p-4">{p.visible?'ظاهر':'مخفي'}</td><td className="p-4"><div className="flex flex-wrap gap-2"><button onClick={()=>editProduct(p)} className="rounded-lg border border-[#cfc2af] px-3 py-2">تعديل</button><button onClick={()=>void toggleVisibility(p)} className="rounded-lg border border-[#cfc2af] px-3 py-2" aria-pressed={p.visible}>{p.visible?'إخفاء':'إظهار'}</button><button onClick={()=>void removeProduct(p)} className="rounded-lg border border-[#ddc1b8] px-3 py-2 text-[#8e362f]">حذف</button></div></td></tr>)}</tbody></table></div>
       </>}
    </section>}
    {tab==='settings'&&<form onSubmit={saveSettings} className="arabic mt-6 max-w-3xl rounded-2xl border border-[#dbd2c4] bg-[#fbf8f1] p-6"><h2 className="text-xl font-semibold">إعدادات المتجر</h2><label className="mt-5 block text-sm">رقم واتساب المتجر<input type="tel" dir="ltr" maxLength={20} required pattern="^\+?[0-9][0-9 ()-]{7,18}$" title="أدخل رقم واتساب مع رمز الدولة أو رقم أردنياً محلياً." placeholder="+962 79 885 7367" value={shopForm.whatsappPhone} onChange={e=>setShopForm({...shopForm,whatsappPhone:e.target.value})} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4 text-left" /><small className="mt-1 block text-[#766b5c]">يُستخدم هذا الرقم في تأكيد الطلب وزر التواصل السريع.</small></label><label className="mt-5 block text-sm">اسم كليك المستعار<input maxLength={100} value={shopForm.cliqAlias} onChange={e=>setShopForm({...shopForm,cliqAlias:e.target.value})} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4" /><small className="mt-1 block text-[#766b5c]">يمكن تركه فارغاً لإيقاف الدفع عبر كليك.</small></label><label className="mt-4 block text-sm">تعليمات الدفع<textarea maxLength={1000} value={shopForm.cliqInstructionsAr} onChange={e=>setShopForm({...shopForm,cliqInstructionsAr:e.target.value})} rows={3} className="mt-2 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] p-3" /><small className="mt-1 block text-[#766b5c]">يجب تعبئة الاسم والتعليمات معاً لإظهار كليك للعميل.</small></label><label className="mt-4 block text-sm">مدة التجهيز المتوقعة<input maxLength={300} required value={shopForm.deliveryLeadTimeAr} onChange={e=>setShopForm({...shopForm,deliveryLeadTimeAr:e.target.value})} className="mt-2 h-12 w-full rounded-xl border border-[#d8cdbb] bg-[#fffdf8] px-4" /></label><button disabled={updateSettings.isPending} className="mt-5 rounded-full bg-[#203b5e] px-6 py-3 text-white">حفظ الإعدادات</button></form>}
     {showForm&&<ProductFormModal form={form} setForm={setForm} editing={!!editing} onClose={()=>setShowForm(false)} onSubmit={saveProduct} busy={pending}/>}
  </main>;
}

function AdminOrderCard({order,onStage}:{order:AdminOrder;onStage:(id:string,stage:OrderStage)=>void}) {
  const stage=order.stage;
  const printSpec = () => {
    const sheetWindow = window.open('', '_blank');
    if (!sheetWindow) {
      window.alert('يرجى السماح بالنوافذ المنبثقة لفتح ورقة الإنتاج.');
      return;
    }
    sheetWindow.document.open();
    sheetWindow.document.write(buildProductionSheetHtml(order));
    sheetWindow.document.close();
  };
  return <article className="arabic rounded-2xl border border-[#dbd2c4] bg-[#fbf8f1] p-5 md:p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs text-[#9b7548]">طلب <b dir="ltr">{order.orderId}</b></p><h3 className="mt-1 text-lg font-semibold">{order.fullName}</h3><a href={`tel:${encodeURIComponent(order.phone)}`} className="mt-1 inline-block text-sm text-[#536276] underline">{order.phone}</a></div><div className="flex flex-wrap gap-2"><button onClick={printSpec} className="inline-flex items-center gap-2 rounded-lg border border-[#cfc2af] px-3 py-2 text-sm"><FileDown size={15}/> ورقة الإنتاج · طباعة / PDF</button>{order.receiptPath&&<a href={order.receiptPath} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-[#cfc2af] px-3 py-2 text-sm"><ImagePlus size={15}/> إيصال كليك</a>}</div></div>
     <div className="mt-4 grid gap-3 border-y border-[#e5dccf] py-4 sm:grid-cols-2">{order.items.map((item,index)=><div key={`${item.productId}-${index}`} className="flex gap-3 text-sm"><img src={item.imageUrl||`${ASSET}bed-white.webp`} alt="" className="h-14 w-14 rounded-lg bg-white object-contain"/><div><b>{item.productNameAr} · ×{item.quantity}</b><p className="text-xs text-[#766b5c]">{item.dimensionsText} · {item.colorNameAr} · {item.woodTypeAr}{item.thicknessMm?` · سماكة ${item.thicknessMm} ملم`:''}</p></div></div>)}</div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div className="text-sm"><b>{money(order.grandTotalJod)}</b><span className="mr-3 text-[#766b5c]">{order.paymentMethod==='cliq'?'كليك':'كاش'}{order.cliqReference?` · ${order.cliqReference}`:''}</span></div><label className="text-sm">المرحلة <select value={stage} onChange={e=>onStage(order.internalOrderId,e.target.value as OrderStage)} className="mr-2 rounded-lg border border-[#d8cdbb] bg-[#fffdf8] p-2">{stages.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label></div>
    {(order.roomDimensions || order.roomPhotoPath) && <div className="mt-3 rounded-lg border p-3 text-sm">{order.roomDimensions && <p>قياس الغرفة: {order.roomDimensions.lengthCm} × {order.roomDimensions.widthCm} × {order.roomDimensions.heightCm} سم</p>}{order.roomPhotoPath && <a className="mt-2 inline-block underline" href={order.roomPhotoPath} target="_blank" rel="noreferrer">فتح صورة / فيديو المساحة</a>}</div>}
    {order.notes&&<p className="mt-3 rounded-lg bg-[#eee8dd] p-3 text-sm"><b>ملاحظات:</b> {order.notes}</p>}
  </article>;
}

function ProductFormModal({form,setForm,editing,onClose,onSubmit,busy}:{form:ProductInput;setForm:(form:ProductInput)=>void;editing:boolean;onClose:()=>void;onSubmit:(e:FormEvent,swatches:ProductInput['swatches'],thicknessOptionsMm:number[])=>void;busy:boolean}) {
  const upload = useCreateUploadUrl();
  const [uploadError,setUploadError] = useState('');
  const [processingImages,setProcessingImages] = useState(false);
  const imagePreviews = useRef(new Map<string,string>());
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<string|null>(null);
  const [swatches,setSwatches] = useState(form.swatches);
  const [finishToAdd,setFinishToAdd] = useState(FINISHES[0]?.id ?? '');
  const [swatchFinish,setSwatchFinish] = useState('مطفي');
  const [swatchError,setSwatchError] = useState('');
  useEffect(() => () => {
    for (const previewUrl of imagePreviews.current.values()) URL.revokeObjectURL(previewUrl);
    imagePreviews.current.clear();
  }, []);
  const addImages = async (files: FileList | null) => {
    if (!files) return;
    setUploadError('');
    const selectedFiles = Array.from(files);
    const existingImages = [...new Set([form.imageUrl, ...(form.images ?? [])].filter((value): value is string => Boolean(value)))];
    const availableSlots = Math.max(0, 12 - existingImages.length);
    if (!availableSlots) {
      setUploadError('وصلت إلى الحد الأقصى: 12 صورة لهذا المنتج.');
      return;
    }
    if (selectedFiles.length > availableSlots) {
      setUploadError(`يمكن حفظ 12 صورة كحد أقصى؛ سيتم رفع أول ${availableSlots} صورة فقط.`);
    }
    setProcessingImages(true);
    let nextForm = { ...form, images: existingImages };
    try {
      for (const file of selectedFiles.slice(0, availableSlots)) {
        let previewUrl: string | null = null;
        try {
          const imagePath = await uploadFile(file, 'product-image', upload.mutateAsync, (preparedFile) => {
            previewUrl = URL.createObjectURL(preparedFile);
          });
          const images = [...(nextForm.images ?? []), imagePath];
          if (previewUrl) {
            imagePreviews.current.set(imagePath, previewUrl);
            previewUrl = null;
          }
          nextForm = { ...nextForm, images, imageUrl: images[0] ?? null };
          setForm(nextForm);
        } catch (error) {
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          throw error;
        }
      }
    } catch (error) {
      setUploadError(productUploadErrorMessage(error));
    } finally {
      setProcessingImages(false);
    }
  };
  const replaceImage = async (imagePath: string, file: File | undefined) => {
    if (!file) return;
    setUploadError('');
    setProcessingImages(true);
    let previewUrl: string | null = null;
    try {
      const newPath = await uploadFile(file, 'product-image', upload.mutateAsync, (preparedFile) => {
        previewUrl = URL.createObjectURL(preparedFile);
      });
      const images = [...new Set([form.imageUrl, ...(form.images ?? [])].filter((value): value is string => Boolean(value)))];
      const imageIndex = images.indexOf(imagePath);
      if (imageIndex < 0) throw new Error('الصورة المحددة لم تعد موجودة في القائمة.');
      images[imageIndex] = newPath;
      const nextImages = [...new Set(images)];
      if (previewUrl) {
        imagePreviews.current.set(newPath, previewUrl);
        previewUrl = null;
      }
      const oldPreview = imagePreviews.current.get(imagePath);
      if (oldPreview) URL.revokeObjectURL(oldPreview);
      imagePreviews.current.delete(imagePath);
      setForm({ ...form, images: nextImages, imageUrl: form.imageUrl === imagePath ? newPath : nextImages[0] ?? null });
    } catch (error) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setUploadError(productUploadErrorMessage(error));
    } finally {
      setProcessingImages(false);
    }
  };
  const removeImage = (imagePath: string) => {
    const images = [...new Set([form.imageUrl, ...(form.images ?? [])].filter((value): value is string => Boolean(value)))]
      .filter((image) => image !== imagePath);
    const previewUrl = imagePreviews.current.get(imagePath);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    imagePreviews.current.delete(imagePath);
    setForm({ ...form, images, imageUrl: form.imageUrl === imagePath ? images[0] ?? null : form.imageUrl });
  };
  const setSwatchPreset = (index: number, finishId: string) => {
    const preset = FINISHES.find((finish) => finish.id === finishId);
    if (!preset) return;
    setSwatches((current) => current.map((swatch, itemIndex) => itemIndex === index
      ? { ...swatch, nameAr: preset.nameAr, hex: preset.hex }
      : swatch));
  };
  const addSwatch = () => {
    const preset = FINISHES.find((finish) => finish.id === finishToAdd);
    if (!preset) return;
    if (swatches.some((swatch) => swatch.hex.toLowerCase() === preset.hex.toLowerCase())) {
      setSwatchError('هذا اللون موجود ضمن خيارات القطعة.');
      return;
    }
    setSwatches((current) => [...current, {
      id: `finish-${Date.now()}-${current.length}`,
      nameAr: preset.nameAr,
      hex: preset.hex,
      finish: swatchFinish,
    }]);
    setSwatchError('');
  };
  const [thicknessOptionsText,setThicknessOptionsText] = useState((form.thicknessOptionsMm??[]).join(', '));
  const [thicknessError,setThicknessError] = useState('');
  const submit = (e:FormEvent) => {
    if (processingImages || upload.isPending) {
      e.preventDefault();
      return;
    }
    if(!swatches.length || swatches.some(s=>!s.nameAr||!/^#[0-9A-Fa-f]{6}$/.test(s.hex)||!s.finish)) {
      e.preventDefault(); setSwatchError('اختر تشطيباً واحداً على الأقل من لوحة الألوان.'); return;
    }
    const thicknessTokens = thicknessOptionsText.split(/[,،]/).map(value=>value.trim()).filter(Boolean);
    const thicknessOptions = thicknessTokens.map(Number);
    if(thicknessOptions.length>10 || thicknessOptions.some(value=>!Number.isInteger(value)||value<1||value>100) || new Set(thicknessOptions).size!==thicknessOptions.length) {
      e.preventDefault(); setThicknessError('أدخل حتى 10 سماكات صحيحة وفريدة بين 1 و100 ملم، مفصولة بفواصل.'); return;
    }
    setSwatchError('');
    setThicknessError('');
    onSubmit(e,swatches,thicknessOptions);
  };
  const previewImages = [...new Set([form.imageUrl, ...(form.images ?? [])].filter((value): value is string => Boolean(value)))];
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#182b40]/65 p-0 sm:items-center sm:p-5"><form onSubmit={submit} className="arabic max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-[#f8f4eb] p-6 shadow-xl sm:rounded-3xl md:p-8">
    <div className="flex items-center justify-between"><h2 className="text-2xl font-semibold">{editing?'تعديل قطعة':'إضافة قطعة جديدة'}</h2><button type="button" disabled={processingImages} onClick={onClose} aria-label="إغلاق" className="rounded-full p-2 hover:bg-[#e8ddcb] disabled:opacity-50"><X/></button></div>
    <label className="mt-5 block rounded-xl border border-dashed border-[#bca98e] p-4 text-sm">رفع صور المنتج أو استبدالها (حتى 12 صورة، JPG / PNG / WebP / AVIF / GIF / BMP، وبحد 15 ميغابايت قبل الضغط)<input disabled={upload.isPending || processingImages} type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp" onChange={(e) => { const files = e.currentTarget.files; void addImages(files); e.currentTarget.value = ''; }} className="mt-2 block w-full" /></label>
    {(upload.isPending || processingImages) && <p role="status" className="mt-2 text-sm">جارٍ ضغط الصور ورفعها إلى مساحة التخزين…</p>}
    {uploadError && <p role="alert" className="mt-2 text-sm text-[#a53932]">{uploadError}</p>}
    <input ref={replaceInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp" className="sr-only" onChange={(event)=>{const file=event.currentTarget.files?.[0]; const target=replaceTargetRef.current; if(target) void replaceImage(target,file); event.currentTarget.value='';}} />
    {previewImages.length > 0 && <div aria-label="معاينة صور المنتج" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{previewImages.map((image,index) => <figure key={`${image}-${index}`} className="overflow-hidden rounded-xl border border-[#e1d7c7] bg-white shadow-sm"><div className="aspect-square"><img src={imagePreviews.current.get(image) ?? image} alt={`معاينة ${index + 1} من صور المنتج`} loading="lazy" decoding="async" className="h-full w-full bg-white object-contain" /></div><figcaption className="grid grid-cols-2 gap-1 border-t border-[#eee6da] p-2"><button type="button" disabled={processingImages} onClick={()=>{replaceTargetRef.current=image;replaceInputRef.current?.click();}} className="rounded-md border border-[#cfc2af] px-2 py-1.5 text-xs">استبدال</button><button type="button" disabled={processingImages} onClick={()=>removeImage(image)} className="rounded-md border border-[#ddc1b8] px-2 py-1.5 text-xs text-[#8e362f]">إزالة</button></figcaption></figure>)}</div>}
    <fieldset disabled={processingImages} className="contents">
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      <label className="text-sm">الاسم بالعربية<input required minLength={2} maxLength={100} value={form.nameAr} onChange={e=>setForm({...form,nameAr:e.target.value})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3"/></label>
      <label className="text-sm">معرّف الرابط<input required pattern="[a-z0-9-]+" minLength={2} maxLength={80} dir="ltr" value={form.slug} onChange={e=>setForm({...form,slug:e.target.value})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3 text-left"/></label>
      <label className="text-sm">القسم<select value={form.category} onChange={e=>setForm({...form,category:e.target.value as ProductCategory})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3">{categories.filter(c=>c.id!=='all').map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
      <label className="text-sm">السعر بالدينار<input required type="number" min="0" max="100000" step=".01" value={form.basePriceJod} onChange={e=>setForm({...form,basePriceJod:Number(e.target.value)})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3"/></label>
       <label className="text-sm">الخصم %<input type="number" min="0" max="100" step="1" value={form.discountPercent??0} onChange={e=>setForm({...form,discountPercent:Number(e.target.value)})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3"/></label>
       <label className="text-sm">المخزون (فارغ = حسب الطلب)<input type="number" min="0" max="100000" step="1" value={form.stockQuantity??''} onChange={e=>setForm({...form,stockQuantity:e.target.value===''?null:Number(e.target.value)})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3"/></label>
      <label className="text-sm">الأبعاد القياسية<input maxLength={120} value={form.standardDimensions} onChange={e=>setForm({...form,standardDimensions:e.target.value})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3"/></label>
      <label className="text-sm">نوع الخشب<input maxLength={80} value={form.woodTypeAr} onChange={e=>setForm({...form,woodTypeAr:e.target.value})} className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3"/></label>
       <label className="text-sm">خيارات السماكة بالملم<input maxLength={40} value={thicknessOptionsText} onChange={e=>setThicknessOptionsText(e.target.value)} placeholder="18, 25" dir="ltr" className="mt-1 h-11 w-full rounded-lg border border-[#d8cdbb] bg-white/60 px-3 text-left"/><span className="mt-1 block text-xs text-[#766b5c]">حتى 10 خيارات، مثل 18, 25</span></label>
    </div>
    <label className="mt-4 block text-sm">الوصف<textarea maxLength={2000} value={form.descriptionAr} onChange={e=>setForm({...form,descriptionAr:e.target.value})} rows={3} className="mt-1 w-full rounded-lg border border-[#d8cdbb] bg-white/60 p-3"/></label>
    <fieldset className="mt-4 rounded-xl border border-[#ded4c3] bg-white/55 p-4"><legend className="px-2 text-sm font-semibold">ألوان وتشطيبات القطعة</legend><p className="mb-3 text-xs text-[#766b5c]">اختر الاسم العربي؛ يربط النظام اللون المعتمد تلقائياً دون إدخال رمز HEX.</p>
      <div className="space-y-2">{swatches.map((swatch,index)=>{const preset=FINISHES.find(f=>f.hex.toLowerCase()===swatch.hex.toLowerCase());return <div key={swatch.id} className="grid gap-2 rounded-lg border border-[#e8dfd2] bg-white p-2 sm:grid-cols-[1fr_130px_auto] sm:items-center"><label className="flex min-w-0 items-center gap-2 text-xs"><span className="h-6 w-6 shrink-0 rounded-full border border-black/10" style={{background:swatch.hex}}/><select aria-label={`اللون ${index+1}`} value={preset?.id??''} onChange={e=>setSwatchPreset(index,e.target.value)} className="h-10 min-w-0 flex-1 rounded-lg border border-[#d8cdbb] bg-[#fffdf8] px-2">{!preset&&<option value="">تشطيب سابق · {swatch.nameAr}</option>}{FINISHES.map(f=><option key={f.id} value={f.id}>{f.nameAr}</option>)}</select></label><select aria-label={`نوع التشطيب ${index+1}`} value={swatch.finish} onChange={e=>setSwatches(current=>current.map((item,itemIndex)=>itemIndex===index?{...item,finish:e.target.value}:item))} className="h-10 rounded-lg border border-[#d8cdbb] bg-[#fffdf8] px-2 text-xs">{!['مطفي','ساتان','ملمس خشبي'].includes(swatch.finish)&&<option value={swatch.finish}>{swatch.finish}</option>}{['مطفي','ساتان','ملمس خشبي'].map(value=><option key={value} value={value}>{value}</option>)}</select><button type="button" onClick={()=>setSwatches(current=>current.filter((_,itemIndex)=>itemIndex!==index))} aria-label={`إزالة ${swatch.nameAr}`} className="rounded-lg border border-[#ddc1b8] px-3 py-2 text-xs text-[#8e362f]">إزالة</button></div>;})}</div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_130px_auto]"><select aria-label="اختر لوناً لإضافته" value={finishToAdd} onChange={e=>setFinishToAdd(e.target.value)} className="h-10 rounded-lg border border-[#d8cdbb] bg-[#fffdf8] px-3 text-sm">{FINISHES.map(f=><option key={f.id} value={f.id}>{f.nameAr}</option>)}</select><select aria-label="نوع التشطيب الجديد" value={swatchFinish} onChange={e=>setSwatchFinish(e.target.value)} className="h-10 rounded-lg border border-[#d8cdbb] bg-[#fffdf8] px-3 text-sm">{['مطفي','ساتان','ملمس خشبي'].map(value=><option key={value} value={value}>{value}</option>)}</select><button type="button" onClick={addSwatch} className="rounded-lg bg-[#203b5e] px-4 py-2 text-sm text-white">إضافة لون</button></div>
    </fieldset>
    {swatchError&&<p role="alert" className="mt-2 text-sm text-[#a53932]">{swatchError}</p>}
     {thicknessError&&<p role="alert" className="mt-2 text-sm text-[#a53932]">{thicknessError}</p>}
    <div className="mt-4 flex flex-wrap gap-5 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={form.available} onChange={e=>setForm({...form,available:e.target.checked})}/>متاح للطلب</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.visible} onChange={e=>setForm({...form,visible:e.target.checked})}/>ظاهر في المعرض</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.featured} onChange={e=>setForm({...form,featured:e.target.checked})}/>اختيار الورشة</label></div>
    </fieldset>
     <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={processingImages} onClick={onClose} className="rounded-full border border-[#cfc2af] px-5 py-3 disabled:opacity-50">إلغاء</button><button disabled={busy || processingImages || upload.isPending} className="rounded-full bg-[#203b5e] px-6 py-3 text-white disabled:opacity-50">{processingImages?'جارٍ رفع الصور…':busy?'جارٍ الحفظ…':'حفظ القطعة'}</button></div>
  </form></div>;
}
function AdminSkeleton(){return <div className="animate-pulse space-y-3">{[1,2,3].map(i=><div key={i} className="h-28 rounded-2xl bg-[#e2d9ca]"/> )}</div>}
function Retry({onRetry}:{onRetry:()=>void}){return <div className="arabic rounded-2xl border border-[#ddc1b8] bg-[#fbf8f1] p-8 text-center"><p>تعذر تحميل البيانات.</p><button onClick={onRetry} className="mt-3 rounded-full bg-[#203b5e] px-5 py-2 text-white">إعادة المحاولة</button></div>}

function Router() {
  return <RoutedErrorBoundary><Switch>
    <Route path="/" component={Home}/>
    <Route path="/room-planner" component={RoomPlanner}/>
    <Route path="/cart" component={CartPage}/>
    <Route path="/track-order" component={TrackingPage}/>
    <Route path="/admin-portal" component={AdminPortal}/>
    <Route component={NotFound}/>
  </Switch></RoutedErrorBoundary>;
}
function RoutedErrorBoundary({children}:{children:ReactNode}) { const [location] = useLocation(); return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>; }
function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/,'')}><Router/></WouterRouter><Toaster/></TooltipProvider></QueryClientProvider>;
}
export default App;
