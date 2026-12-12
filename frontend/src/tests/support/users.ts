import type { User } from '@/api/types'

export const reservationEmployee: User = {
  id: 1,
  username: '1001',
  first_name: 'Test',
  last_name: 'Employee',
  is_active: true,
  is_superuser: false,
  must_change_password: false,
  roles: ['Employee'],
  permissions: [],
}
