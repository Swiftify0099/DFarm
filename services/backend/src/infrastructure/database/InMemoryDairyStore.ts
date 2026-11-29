// Deprecated: In-memory dairy registry store is empty in all runtime environments.
// Production and test paths must use PostgreSQL control-plane and tenant databases.

function assertNotProductionStoreAccess(symbolName: string): void {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error(`SECURITY VIOLATION: Attempted access to deprecated ${symbolName} in production runtime.`);
  }
}

class EmptyDeprecatedStore extends Map<string, any> {
  private readonly storeName: string;

  constructor(storeName: string) {
    super();
    this.storeName = storeName;
  }

  override set(_key: string, _value: any): this {
    assertNotProductionStoreAccess(this.storeName);
    return super.set(_key, _value);
  }
}

export const inMemoryDairies = new EmptyDeprecatedStore('inMemoryDairies');
export const inMemoryAdmins = new EmptyDeprecatedStore('inMemoryAdmins');
export const inMemoryInvitationsByHash = new EmptyDeprecatedStore('inMemoryInvitationsByHash');
export const inMemoryInvitationsById = new EmptyDeprecatedStore('inMemoryInvitationsById');

export function getInMemoryDairyById(_id: string): any {
  assertNotProductionStoreAccess('getInMemoryDairyById');
  return undefined;
}

export function getInMemoryDairyByPhone(_phone: string): any {
  assertNotProductionStoreAccess('getInMemoryDairyByPhone');
  return undefined;
}

export function getAllInMemoryDairies(): any[] {
  assertNotProductionStoreAccess('getAllInMemoryDairies');
  return [];
}
