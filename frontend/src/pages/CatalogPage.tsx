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
    handleInventoryChanged,
  } = useCatalogCreation(user)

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
      {canAddAny && (
      <details className="open:z-30 relative group overflow-visible rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer bg-accent-soft dark:bg-active px-5 py-5 text-base font-bold text-accent hover:bg-active">
          مدیریت منو
        </summary>
        <div className="grid grid-cols-1 gap-3 bg-raised p-4">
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
      </details>
)}
      <details className="open:z-30 relative group overflow-visible rounded-xl border border-line bg-surface">
        <summary className="cursor-pointer bg-accent-soft dark:bg-active px-5 py-5 text-base font-bold text-accent hover:bg-active">
          فهرست کاتالوگ
        </summary>
        <div className="grid gap-3 bg-raised p-4">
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
