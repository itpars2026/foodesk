export const queryKeys = {
  reservations: {
    all: ['private', 'reservations'] as const,

    weeklyRoot: ['private', 'reservations', 'weekly'] as const,

    weekly: (start: string) =>
      ['private', 'reservations', 'weekly', start] as const,

    monthlyPricingRoot: [
      'private',
      'reservations',
      'monthly-pricing',
    ] as const,

    monthlyPricing: (year: number, month: number) =>
      [
        'private',
        'reservations',
        'monthly-pricing',
        year,
        month,
      ] as const,

    holidaysRoot: ['private', 'reservations', 'holidays'] as const,

    holidays: (start: string) =>
      ['private', 'reservations', 'holidays', start] as const,

    wallet: ['private', 'reservations', 'wallet'] as const,

    history: ['private', 'reservations', 'history'] as const,

    historySubsidies: [
      'private',
      'reservations',
      'history',
      'subsidies',
    ] as const,
  },

  notifications: {
    all: ['private', 'notifications'] as const,

    inbox: ['private', 'notifications', 'inbox'] as const,

    list: ['private', 'notifications', 'inbox', 'list'] as const,

    unread: ['private', 'notifications', 'inbox', 'unread'] as const,

    management: ['private', 'notifications', 'management'] as const,

    roles: ['private', 'notifications', 'management', 'roles'] as const,
  },

  holidays: {
    all: ['private', 'holidays'] as const,

    lists: ['private', 'holidays', 'list'] as const,

    list: (status: 'all' | 'active' | 'cancelled', page: number) =>
      ['private', 'holidays', 'list', status, page] as const,

    previews: ['private', 'holidays', 'preview'] as const,

    preview: (date: string) =>
      ['private', 'holidays', 'preview', date] as const,

    cancelPreviews: ['private', 'holidays', 'cancel-preview'] as const,

    cancelPreview: (id: number) =>
      ['private', 'holidays', 'cancel-preview', id] as const,
  },

  reports: {
    all: ['private', 'reports'] as const,

    buildingsRoot: [
      'private',
      'reports',
      'buildings',
    ] as const,

    buildings: (from: string, to: string) =>
      [
        'private',
        'reports',
        'buildings',
        from,
        to,
      ] as const,
  },

  groups: {
    all: ['private', 'groups'] as const,
    list: ['private', 'groups', 'list'] as const,
    permissions: ['private', 'groups', 'permissions'] as const,
    employees: ['private', 'groups', 'employees'] as const,

    membersRoot: ['private', 'groups', 'members'] as const,

    members: (groupId: number) =>
      ['private', 'groups', 'members', groupId] as const,
  },

  monthlyPricing: {
    all: ['private', 'monthly-pricing'] as const,

    list: ['private', 'monthly-pricing', 'list'] as const,

    detail: (id: number) =>
      ['private', 'monthly-pricing', 'detail', id] as const,
  },

  catalog: {
    all: ['private', 'catalog'] as const,
    foods: ['private', 'catalog', 'foods'] as const,
    sides: ['private', 'catalog', 'sides'] as const,
    drinks: ['private', 'catalog', 'drinks'] as const,
    categories: ['private', 'catalog', 'categories'] as const,
  },

  employees: {
    all: ['private', 'employees'] as const,
    importsRoot: (userId: number) => ['private', 'employees', 'imports', userId] as const,
    imports: (userId: number, page: number) => ['private', 'employees', 'imports', userId, page] as const,
    searchRoot: ['private', 'employees', 'search'] as const,
    search: (query: string) =>
      ['private', 'employees', 'search', query] as const,
  },

  profile: {
    all: ['private', 'profile'] as const,
    details: ['private', 'profile', 'details'] as const,
    options: ['private', 'profile', 'options'] as const,

    subsidyPreferences: [
      'private',
      'profile',
      'subsidy-preferences',
    ] as const,
  },
} as const
