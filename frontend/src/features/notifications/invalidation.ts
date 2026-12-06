import type { QueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../app/queryKeys'
import { invalidateFresh } from '../../app/queryInvalidation'

export async function invalidateNotificationInbox(
  client: QueryClient,
): Promise<void> {
  await invalidateFresh(
    client,
    queryKeys.notifications.inbox,
  )
}
