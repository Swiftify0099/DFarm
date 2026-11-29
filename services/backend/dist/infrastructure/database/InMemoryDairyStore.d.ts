declare class EmptyDeprecatedStore extends Map<string, any> {
    private readonly storeName;
    constructor(storeName: string);
    set(_key: string, _value: any): this;
}
export declare const inMemoryDairies: EmptyDeprecatedStore;
export declare const inMemoryAdmins: EmptyDeprecatedStore;
export declare const inMemoryInvitationsByHash: EmptyDeprecatedStore;
export declare const inMemoryInvitationsById: EmptyDeprecatedStore;
export declare function getInMemoryDairyById(_id: string): any;
export declare function getInMemoryDairyByPhone(_phone: string): any;
export declare function getAllInMemoryDairies(): any[];
export {};
//# sourceMappingURL=InMemoryDairyStore.d.ts.map