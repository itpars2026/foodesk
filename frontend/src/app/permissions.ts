import type { User } from '@/api/types'

export function hasPermission(user: User, permission: string): boolean {
  return user.is_active && (
    user.is_superuser || user.permissions.includes(permission)
  )
}

const catalogPermissions = [
  'food.add_food',
  'food.change_food',
  'food.add_side',
  'food.change_side',
  'food.add_drink',
  'food.change_drink',
  'food.add_menu',
  'food.change_menu',
  'food.add_menucategory',
  'food.change_menucategory',
] as const

export function isManager(user: User): boolean {
  return catalogPermissions.some((permission) =>
    hasPermission(user, permission)
  )
}

export function canSeeReport(user: User): boolean {
  return hasPermission(user, 'food.view_management_reports')
}

export function canCreateEmployee(user: User): boolean {
  return hasPermission(user, 'core.add_customuser')
}


export function canCreateOrganizationReference(user: User): boolean {
  return !user.must_change_password && canCreateEmployee(user) && (
    user.is_superuser || user.roles.includes('hrFood')
  )
}

// Keep this presentation guard aligned with CanImportEmployees on the API.
export function canImportEmployees(user: User): boolean {
  return user.is_active && (user.is_superuser || (
    !user.must_change_password && user.roles.includes('hrFood') &&
    hasPermission(user, 'core.add_customuser') &&
    hasPermission(user, 'core.change_customuser')
  ))
}

export function canAccessCatalog(user: User): boolean {
  return isManager(user) ||
    hasPermission(user, 'food.view_menucategory') ||
    hasPermission(user, 'food.manage_monthly_pricing') ||
    hasPermission(user, 'food.view_monthly_pricing') || (
    user.is_active && user.roles.includes('hrFood')
  )
}

// Presentation guard only; the reservation API remains authoritative.
export function canModifyOwnReservations(user: User): boolean {
  if (!user.is_active) return false
  if (user.is_superuser) return true
  if (user.must_change_password) return false

  return !user.roles.includes('Viewer') ||
    user.roles.includes('Employee') ||
    user.roles.includes('hrFood')
}
