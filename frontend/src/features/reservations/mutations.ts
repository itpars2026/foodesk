import { useMutation } from '@tanstack/react-query'

import { api } from '../../api/client'
import type { Reservation } from '../../api/types'
import {
  useSessionMutationScope,
} from '../../app/sessionMutationScope'

export type ReservationPayload = {
  building?: number
  food_quantity: number
  sides: {
    side: number
    quantity: number
  }[]
  drinks: {
    drink: number
    quantity: number
  }[]
}

export type CreateReservationPayload = {
  reservations: (
    ReservationPayload & {
      menu: number
      building: number
    }
  )[]
}

export type UpdateReservationPayload = {
  id: number
  item: ReservationPayload
}

export function useReservationMutations() {
  const scope = useSessionMutationScope()

  const create = useMutation({
    mutationKey: [
      'private',
      'reservations',
      'create',
    ],

    mutationFn: (payload: CreateReservationPayload) =>
      scope.run((signal) =>
        api<Reservation[]>('/reservations', {
          method: 'POST',
          body: JSON.stringify(payload),
          signal,
        }),
      ),

    retry: false,
    networkMode: 'always',
  })

  const update = useMutation({
    mutationKey: [
      'private',
      'reservations',
      'update',
    ],

    mutationFn: ({ id, item }: UpdateReservationPayload) =>
      scope.run((signal) =>
        api<Reservation>(`/reservations/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(item),
          signal,
        }),
      ),

    retry: false,
    networkMode: 'always',
  })

  const cancel = useMutation({
    mutationKey: [
      'private',
      'reservations',
      'cancel',
    ],

    mutationFn: (id: number) =>
      scope.run((signal) =>
        api<Reservation>(`/reservations/${id}/cancel`, {
          method: 'POST',
          body: '{}',
          signal,
        }),
      ),

    retry: false,
    networkMode: 'always',
  })

  return {
    create,
    update,
    cancel,
  }
}
