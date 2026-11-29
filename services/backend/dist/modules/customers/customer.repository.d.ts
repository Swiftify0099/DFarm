import type { CreateCustomerParams, UpdateCustomerParams, CustomerQueryFilter, PaginatedCustomersResult, CustomerProfile } from './customer.types.js';
export declare class CustomerRepository {
    private static validateOrganizationId;
    private static getTenantDb;
    private static executeSql;
    static createCustomerAtomic(params: CreateCustomerParams, overrideClient?: unknown): Promise<CustomerProfile>;
    static getCustomerById(customerId: string, overrideClient?: unknown, organizationId?: string): Promise<CustomerProfile | null>;
    static findById(customerId: string, organizationId: string, overrideClient?: unknown): Promise<CustomerProfile | null>;
    static findAll(filter: CustomerQueryFilter, overrideClient?: unknown): Promise<PaginatedCustomersResult>;
    static listPaginated(filter: CustomerQueryFilter, overrideClient?: unknown): Promise<PaginatedCustomersResult>;
    static update(customerId: string, organizationId: string, params: UpdateCustomerParams, updatedBy: string, overrideClient?: unknown): Promise<CustomerProfile>;
    static softDeleteAtomic(customerId: string, organizationId: string, deletedBy: string, reason: string, overrideClient?: unknown): Promise<CustomerProfile>;
    static restoreAtomic(customerId: string, organizationId: string, restoredBy: string, reason: string, overrideClient?: unknown): Promise<CustomerProfile>;
}
//# sourceMappingURL=customer.repository.d.ts.map