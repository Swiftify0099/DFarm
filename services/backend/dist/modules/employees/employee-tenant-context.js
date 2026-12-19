// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// STRICT TENANT CONTEXT & AUTHORIZATION GUARD FOR EMPLOYEE / ATTENDANCE / PAYROLL
// ==============================================================================
import { assertValidStrictTenantContext, createStrictTenantMiddleware, getStrictModuleTenantDb, queryModuleTenant, withModuleTenantTransaction, } from '../shared/strict-tenant-context.js';
export const enforceEmployeeTenantMiddleware = createStrictTenantMiddleware({
    rejectPlatformRoles: true,
});
export async function assertValidEmployeeTenantContext(auth) {
    return assertValidStrictTenantContext(auth, { rejectPlatformRoles: true });
}
export async function getStrictEmployeeTenantDb(auth) {
    return getStrictModuleTenantDb(auth, { rejectPlatformRoles: true });
}
export async function withEmployeeTenantTransaction(auth, fn) {
    return withModuleTenantTransaction(auth, fn, { rejectPlatformRoles: true });
}
export async function queryEmployeeTenant(auth, text, params) {
    return queryModuleTenant(auth, text, params, { rejectPlatformRoles: true });
}
//# sourceMappingURL=employee-tenant-context.js.map