// Deprecated: In-memory dairy registry store is empty in all runtime environments.
// Production and test paths must use PostgreSQL control-plane and tenant databases.
function assertNotProductionStoreAccess(symbolName) {
    if (process.env['NODE_ENV'] === 'production') {
        throw new Error(`SECURITY VIOLATION: Attempted access to deprecated ${symbolName} in production runtime.`);
    }
}
class EmptyDeprecatedStore extends Map {
    storeName;
    constructor(storeName) {
        super();
        this.storeName = storeName;
    }
    set(_key, _value) {
        assertNotProductionStoreAccess(this.storeName);
        return super.set(_key, _value);
    }
}
export const inMemoryDairies = new EmptyDeprecatedStore('inMemoryDairies');
export const inMemoryAdmins = new EmptyDeprecatedStore('inMemoryAdmins');
export const inMemoryInvitationsByHash = new EmptyDeprecatedStore('inMemoryInvitationsByHash');
export const inMemoryInvitationsById = new EmptyDeprecatedStore('inMemoryInvitationsById');
export function getInMemoryDairyById(_id) {
    assertNotProductionStoreAccess('getInMemoryDairyById');
    return undefined;
}
export function getInMemoryDairyByPhone(_phone) {
    assertNotProductionStoreAccess('getInMemoryDairyByPhone');
    return undefined;
}
export function getAllInMemoryDairies() {
    assertNotProductionStoreAccess('getAllInMemoryDairies');
    return [];
}
//# sourceMappingURL=InMemoryDairyStore.js.map