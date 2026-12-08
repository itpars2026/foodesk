import type { CatalogItem } from '@/api/types'

export default function CatalogSummary({ foods, sides, drinks }: { foods: CatalogItem[]; sides: CatalogItem[]; drinks: CatalogItem[] }) {
  return (
    <section
      aria-label="کاتالوگ موجود"
      className="col-span-full flex min-w-0 items-center justify-between gap-[18px] rounded-xl border border-line bg-surface p-[18px] max-[680px]:col-auto max-[680px]:flex-col max-[680px]:items-start"
    >
      <h2 className="m-0 text-base">کاتالوگ موجود</h2>
      <div className="flex flex-wrap gap-[18px] text-[13px] text-muted max-[680px]:gap-3">
        <span>غذا <strong className="ms-[5px] text-ink">{foods.length}</strong></span>
        <span>پیش‌غذا <strong className="ms-[5px] text-ink">{sides.length}</strong></span>
        <span>نوشیدنی <strong className="ms-[5px] text-ink">{drinks.length}</strong></span>
      </div>
    </section>
  )
}
