import type { ReactNode } from 'react';
import { ErrorBoundary, type ErrorFallbackProps } from '@/components/error-boundary';

function ShowroomErrorFallback({ resetError }: ErrorFallbackProps) {
  return <div className="flex min-h-[260px] flex-col items-center justify-center gap-4 rounded-3xl border border-[#ded4c3] bg-[#eee6d8] p-6 text-center" dir="rtl" role="alert">
    <img
      src={`${import.meta.env.BASE_URL}assets/bed-white.webp`}
      alt="مرجع سرير سكنى بتخزين مدمج"
      onError={(event) => { event.currentTarget.hidden = true; }}
      className="max-h-52 rounded-xl object-contain"
    />
    <p className="max-w-lg text-sm leading-7 text-[#5e594f]">
      تعذر تحميل معاينة الأثاث ثلاثية الأبعاد. يمكنك متابعة التصفح والطلب، أو إعادة المحاولة.
    </p>
    <button
      type="button"
      onClick={resetError}
      className="rounded-full bg-[#203b5e] px-5 py-2.5 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b7864a]"
    >
      إعادة تحميل المعاينة
    </button>
  </div>;
}

/** Isolates lazy-import and React-render failures from the rest of the store. */
export function ShowroomGuard({ children }: { children: ReactNode }) {
  return <ErrorBoundary FallbackComponent={ShowroomErrorFallback}>{children}</ErrorBoundary>;
}
