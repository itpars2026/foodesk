import { RefreshCw } from 'lucide-react'
import { iconButtonClass } from '@/components/ui/buttonStyles'

import type { useCatalogCreation } from '@/features/catalog/hooks/useCatalogCreation'

type CatalogHeaderProps = Pick<
  ReturnType<typeof useCatalogCreation>,
  | 'refreshing'
  | 'submitting'
  | 'loadCatalog'
>

export default function CatalogHeader({
  refreshing,
  submitting,
  loadCatalog,
}: CatalogHeaderProps) {
  return (
<div className="mb-[25px] flex items-end justify-between gap-[18px] max-[680px]:mb-[18px] max-[680px]:items-start [&_h1]:m-0 [&_h1]:text-[clamp(26px,3vw,34px)] [&_h1]:leading-[1.35] [&_h1]:tracking-[-0.8px] max-[680px]:[&_h1]:text-[27px]"><div><p className="mt-0 mb-2 text-xs font-bold text-accent">ویژهٔ HR</p><h1 id="catalog-title">مدیریت منو و اعلان‌ها</h1><p className="mt-[7px] mb-0 text-sm leading-[1.7] text-muted max-[680px]:max-w-[440px] max-[680px]:text-xs">منوی روز، کاتالوگ غذاها و اعلان‌های سازمانی را مدیریت کن.</p></div><button aria-label="تازه‌سازی کاتالوگ" className={iconButtonClass} onClick={() => void loadCatalog()} disabled={refreshing || submitting} type="button"><RefreshCw size={18} className={refreshing ? "animate-spin" : undefined} /></button></div>
  )
}
