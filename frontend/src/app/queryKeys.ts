export const queryKeys = {
  reservations: {
    all: ['private', 'reservations'] as const,

    weeklyRoot: ['private', 'reservations', 'weekly'] as const,

    weekly: (start: string) =>
      ['private', 'reservations', 'weekly', start] as const,

    holidaysRoot: ['private', 'reservations', 'holidays'] as const,

    holidays: (start: string) =>
      ['private', 'reservations', 'holidays', start] as const,

    wallet: ['private', 'reservations', 'wallet'] as const,

    history: ['private', 'reservations', 'history'] as const,
  },

  catalog: {
    all: ['private', 'catalog'] as const,
    sides: ['private', 'catalog', 'sides'] as const,
    drinks: ['private', 'catalog', 'drinks'] as const,
    categories: ['private', 'catalog', 'categories'] as const,
  },

  profile: {
    all: ['private', 'profile'] as const,
    details: ['private', 'profile', 'details'] as const,
    options: ['private', 'profile', 'options'] as const,
  },
} as const
