import CatalogMonthlyPricing from '@/features/catalog/components/CatalogMonthlyPricing'
import { useState } from 'react'
import CatalogCategoryForm from '@/features/catalog/components/CatalogCategoryForm'
import CatalogCategoryInventory from '@/features/catalog/components/CatalogCategoryInventory'
import CatalogExcelImportForm from '@/features/catalog/components/CatalogExcelImportForm'
import CatalogCreateFoodForm from '@/features/catalog/components/CatalogCreateFoodForm'
import CatalogCreateMenuForm from '@/features/catalog/components/CatalogCreateMenuForm'
import CatalogCreateExtraForm from '@/features/catalog/components/CatalogCreateExtraForm'
import CatalogHeader from '@/features/catalog/components/CatalogHeader'
import CatalogSummary from '@/features/catalog/components/CatalogSummary'
import CatalogInventory from '@/features/catalog/components/CatalogInventory'
import NotificationManagement from '@/features/notifications/components/NotificationManagement'
import HolidayManagement from '@/features/holidays/components/HolidayManagement'

import type { User } from '@/api/types'
import { hasPermission } from '@/app/permissions'
import ErrorMessage from '@/components/ui/ErrorMessage'
import LoadingRows from '@/components/ui/LoadingRows'

import { useCatalogCreation } from '@/features/catalog/hooks/useCatalogCreation'

export default function CatalogPage({ user }: { user: User }) {
  const {
    foods,
    sides,
    drinks,
    categories,
    loading,
    refreshing,
    catalogError,
    submitting,
    foodName,
    setFoodName,
    foodPrice,
    setFoodPrice,
    containerPrice,
    setContainerPrice,
    foodImagePreview,
    foodImageInputRef,
    selectFoodImage,
    clearFoodImage,
    itemImagePreview,
    itemImageInputRef,
    selectItemImage,
    clearItemImage,
    menuDate,
    setMenuDate,
    selectedFood,
    setSelectedFood,
    menuCategory,
    setMenuCategory,
    selectedKind,
    setKind,
    canAddFood,
    canAddMenu,
    canAddSide,
    canAddDrink,
    canAddAny,
    canAddCategory,
    canEditCategory,
    itemName,
    setItemName,
    itemPrice,
    setItemPrice,
    notice,
    editNotice,
    error,
    loadCatalog,
    createFood,
    createCatalogItem,
    createMenu,
    createCategory,
    updateCategory,
    handleInventoryChanged,
  } = useCatalogCreation(user)

  const [preferredAddMode, setAddMode] =
    useState<'manual' | 'excel'>('manual')

  const canImportWorkbook = hasPermission(
    user,
    'food.manage_monthly_pricing',
  )

  const addMode = !canAddAny
    ? 'excel'
    : !canImportWorkbook
      ? 'manual'
      : preferredAddMode

  const canViewMonthlyPricing = hasPermission(
    user, 'food.view_monthly_pricing',
  )

  const canViewCategories =
    canAddCategory ||
    canEditCategory ||
    hasPermission(user, 'food.view_menucategory')

  const [inventoryMode, setInventoryMode] =
    useState<'monthly' | 'catalog' | 'categories'>(
      canViewMonthlyPricing
        ? 'monthly'
        : canViewCategories
          ? 'categories'
          : 'catalog',
    )

  const inventoryTabs = [
    ...(canViewMonthlyPricing
      ? [['monthly', 'قیمت‌گذاری ماهانه'] as const]
      : []),
    ['catalog', 'مشخصات محصولات'] as const,
    ...(canViewCategories
      ? [['categories', 'دسته‌بندی‌ها'] as const]
      : []),
  ]

  const [inventoryOpen, setInventoryOpen] = useState(false)

  const showMonthlyPricing =
    canViewMonthlyPricing && inventoryMode === 'monthly'

  const showCategories =
    canViewCategories && inventoryMode === 'categories'

  return <section className="min-w-0" aria-labelledby="catalog-title">
    <CatalogHeader
          refreshing={refreshing}
          submitting={submitting}
          loadCatalog={loadCatalog}
        />
    {editNotice && (
      <p
        role="status"
        aria-live="polite"
        className="mb-[14px] rounded-lg border border-[#e8c976] dark:border-line bg-[#fff5cf] dark:bg-raised px-4 py-3 text-sm font-medium text-[#805b12] dark:text-ink"
      >
        {editNotice}
      </p>
    )}
    {notice && <p className="mb-[14px] rounded-[9px] border border-[#c9e5d7] dark:border-line bg-[#f0faf4] dark:bg-raised p-[14px] leading-[1.8] text-[#176441] dark:text-ink" role="status">{notice}</p>}
    {error && <ErrorMessage message={error} />}
    {catalogError && catalogError !== error && (
      <ErrorMessage message={catalogError} />
    )}
    {loading ? <LoadingRows /> : <div className="grid gap-4">
      {(canAddAny || canImportWorkbook) && (
      <details className="open:z-30 relative group overflow-visible rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer bg-accent-soft dark:bg-active px-5 py-5 text-base font-bold text-accent hover:bg-active">
          افزودن
        </summary>
        <div className="grid min-w-0 gap-3 bg-raised p-2 sm:p-4">
          {canAddAny && canImportWorkbook && (
            <div
              role="group"
              aria-label="روش افزودن"
              className="grid w-full grid-cols-2 gap-1 rounded-lg border border-line bg-surface p-1 sm:justify-self-start sm:w-fit sm:min-w-[280px]"
            >
              {([
                ['manual', 'ثبت دستی'],
                ['excel', 'ورود از اکسل'],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={addMode === mode}
                  disabled={submitting}
                  onClick={() => setAddMode(mode)}
                  className={`min-h-11 rounded-md px-4 py-2 text-sm sm:min-h-9 font-bold transition-colors disabled:opacity-50 ${
                    addMode === mode
                      ? 'bg-accent text-white'
                      : 'text-ink hover:bg-active'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {canImportWorkbook && (
            <div hidden={addMode !== 'excel'}>
              <CatalogExcelImportForm />
            </div>
          )}

          <div className={addMode === 'manual' ? 'grid gap-3' : 'hidden'}>

{canAddFood && (
      <CatalogCreateFoodForm
          submitting={submitting}
          foodName={foodName}
          setFoodName={setFoodName}
          foodPrice={foodPrice}
          setFoodPrice={setFoodPrice}
          containerPrice={containerPrice}
          setContainerPrice={setContainerPrice}
          foodImagePreview={foodImagePreview}
          foodImageInputRef={foodImageInputRef}
          selectFoodImage={selectFoodImage}
          clearFoodImage={clearFoodImage}
          createFood={createFood}
        />
)}
{canAddCategory && (
  <details className="open:z-30 relative min-w-0 overflow-visible rounded-xl border border-line bg-surface">
    <summary className="cursor-pointer border-b border-line bg-raised px-5 py-4 text-sm font-semibold text-ink hover:bg-active">
      افزودن دسته‌بندی
    </summary>

    <div className="p-3 sm:p-4">
      <CatalogCategoryForm
        submitting={submitting}
        onSubmit={createCategory}
      />
    </div>
  </details>
)}

{canAddMenu && (
      <CatalogCreateMenuForm
          submitting={submitting}
          menuDate={menuDate}
          setMenuDate={setMenuDate}
          menuCategory={menuCategory}
          setMenuCategory={setMenuCategory}
          categories={categories}
          foods={foods}
          selectedFood={selectedFood}
          setSelectedFood={setSelectedFood}
          refreshing={refreshing}
          catalogError={catalogError}
          createMenu={createMenu}
        />
)}
{(canAddSide || canAddDrink) && (
      <CatalogCreateExtraForm
          submitting={submitting}
          selectedKind={selectedKind}
          setKind={setKind}
          canAddSide={canAddSide}
          canAddDrink={canAddDrink}
          itemName={itemName}
          setItemName={setItemName}
          itemPrice={itemPrice}
          setItemPrice={setItemPrice}
          itemImagePreview={itemImagePreview}
          itemImageInputRef={itemImageInputRef}
          selectItemImage={selectItemImage}
          clearItemImage={clearItemImage}
          createCatalogItem={createCatalogItem}
        />
)}
      </div>
</div>
      </details>
)}
      <details
          onToggle={event =>
            setInventoryOpen(event.currentTarget.open)
          }
          className="open:z-30 relative group overflow-visible rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer bg-accent-soft dark:bg-active px-5 py-5 text-base font-bold text-accent hover:bg-active">
          فهرست منو
        </summary>
        <div className="grid min-w-0 gap-3 bg-raised p-2 sm:p-4">
          {inventoryTabs.length > 1 && (
            <div
              role="group"
              aria-label="نوع فهرست"
              className="flex w-full flex-wrap gap-1 rounded-lg border border-line bg-surface p-1 sm:w-fit sm:justify-self-start"
            >
              {inventoryTabs.map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={inventoryMode === mode}
                  disabled={submitting}
                  onClick={() => setInventoryMode(mode)}
                  className={`min-h-11 flex-1 whitespace-nowrap rounded-md px-3 py-2 text-xs font-bold sm:min-h-9 sm:flex-none sm:text-sm ${
                    inventoryMode === mode
                      ? 'bg-accent text-white'
                      : 'text-ink hover:bg-active'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {inventoryOpen && showMonthlyPricing && (
            <CatalogMonthlyPricing
              user={user}
              foods={foods}
              sides={sides}
              drinks={drinks}
            />
          )}

          {inventoryOpen && showCategories && (
            <CatalogCategoryInventory
              canEdit={canEditCategory}
              submitting={submitting}
              onUpdate={updateCategory}
            />
          )}

          <div className={showMonthlyPricing || showCategories ? 'hidden' : 'grid gap-3'}>
          <CatalogSummary foods={foods} sides={sides} drinks={drinks} />
      <CatalogInventory
        foods={foods}
        sides={sides}
        drinks={drinks}
        canEdit={{
          foods: hasPermission(user, 'food.change_food'),
          sides: hasPermission(user, 'food.change_side'),
          drinks: hasPermission(user, 'food.change_drink'),
        }}
        onChanged={handleInventoryChanged}
      />
        </div>
</div>
      </details>
      {(user.is_superuser || user.roles.includes('hrFood')) && (
        <>
          <HolidayManagement />
          <NotificationManagement isSuperAdmin={user.is_superuser} />
        </>
      )}
    </div>}
  </section>
}
