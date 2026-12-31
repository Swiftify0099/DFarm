# DFarm Super Admin — API, Database Impact व External Integrations Reference

**दस्तऐवज क्रमांक:** Document 8 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** सर्व API routes, middleware, service methods आणि DB tables **`SOURCE VERIFIED`** आहेत. Runtime/DB व्यवहार अद्याप **`NOT VERIFIED`**.  
**Base Prefix:** `/api/v1` (`services/backend/src/presentation/routes/index.ts`)  
**संबंधित Frontend Client:** `apps/dfarm-super-admin/src/api/client.ts`

> **सुरक्षा सूचना:** या दस्तऐवजात कोणतेही API keys, passwords, OTPs, JWTs किंवा connection strings नाहीत. DB तपासणीसाठी केवळ मंजूर **read-only** पद्धती (read-replica किंवा QA read-only role) वापरा; कधीही unrestricted `UPDATE`/`DELETE` SQL चालवू नका.

---

## 1. संपूर्ण API → Backend → Database Impact तक्ता (`SOURCE VERIFIED`)

**Auth Middleware संकेताक्षर:**
- `PUBLIC` = Login आवश्यक नाही (काहींवर `rateLimit` किंवा signed token).
- `AUTH` = `authenticate` (वैध DB-verified JWT).
- `STAFF` = `requirePlatformStaffRole` (`SUPER_ADMIN` किंवा `PLATFORM_OPERATOR`).
- `SA` = `requireSuperAdminRole` किंवा `authorizeRoles('SUPER_ADMIN')`.
- `PERM(x)` = `authorizePermission(x)`.
- `OWN_OR_SA` = `SUPER_ADMIN` किंवा स्वतःच्या `organizationId` साठी Dairy Staff.

### 1.1 Authentication, Session & Realtime SSE (`auth.routes.ts`, `super-admin.routes.ts`)

| Function ID | Frontend Action | API Method & Route | Auth Middleware | Backend Logic / Service | DB Entity (Central / Tenant) | R/W | Audit Event | Downstream Effect |
|---|---|---|---|---|---|---|---|---|
| `SA-AUTH-001` | Login OTP मागवणे | `POST /auth/super-admin/otp/request` | `PUBLIC` (`otpRequestLimiter` 10/min) | `RequestAdminOtpUseCase` (`PLATFORM_ADMIN`) → `DoveOtpService.sendOtp` | Central: `users`, `otp_rate_limits` / OTP challenge | R/W | — | Dove SMS पाठवतो (test mode शिवाय OTP लपवलेला) |
| `SA-AUTH-001` | Login OTP पडताळणी | `POST /auth/super-admin/otp/verify` | `PUBLIC` (`otpVerifyLimiter` 20/min) | `VerifyAdminOtpUseCase` → `HmacJwtTokenService` | Central: `users`, `organizations`, `staff_permission_grants` | R/W | — | Access + Refresh JWT जारी |
| `SA-AUTH-007` | सत्र पडताळणी (`/me`) | `GET /auth/super-admin/me` | `AUTH` (`PLATFORM_ADMIN`) | `createAdminMeHandler` → `PermissionService` | Central: `users`, `organizations`, `user_center_assignments`, `dairy_centers` | R | — | `role`, `permissions`, `serverTime` परत |
| `SA-AUTH-007` | Token Refresh | `POST /auth/refresh-token` | `PUBLIC` (refresh token आवश्यक) | `RefreshTokenUseCase` | Central: revocation / `users` | R/W | — | नवीन JWT; revoked असल्यास `401` |
| `SA-AUTH-006` | Sign Out | `POST /auth/logout` | `PUBLIC` (token असल्यास revoke) | `tokenRevocationService.revokeAsync` | Central: token revocation table | W | — | DB outage असल्यास `503 REVOCATION_DB_UNAVAILABLE` |
| `SA-AUTH-012` | SSE Ticket मिळवणे | `POST /super-admin/events/ticket` | `AUTH` + `STAFF` | `sseTicketService.issueTicket` (30s, single-use) | In-memory security ticket | W | — | Raw JWT URL मध्ये जात नाही |
| `SA-AUTH-012` | SSE Live Stream | `GET /super-admin/events` | `authenticateSuperAdminSseStream` | `superAdminRealtimePublisher.registerClient` | In-memory stream + `Last-Event-ID` | R | — | Live alerts / dashboard / support events |
| `SA-AUTH-008` | Invitation Link तपासणी | `GET /dairies/invitations/validate` | `PUBLIC` | `findInvitationByToken` (`sha256`) | Central: `dairy_admin_invitations`, `organizations`, `users` | R | — | Masked email/mobile परत |
| `SA-AUTH-009` | Activation OTP मागवणे | `POST /dairies/invitations/otp/request` | `PUBLIC` (`10/15min`) | `doveOtpService.sendOtp` (`ADMIN_LOGIN`) | Central: `dairy_admin_invitations`, `otp_rate_limits` | R/W | — | Primary Admin मोबाइलवर SMS OTP |
| `SA-AUTH-009` | Activation पूर्ण करणे | `POST /dairies/invitations/activate` | `PUBLIC` (`20/15min`) | Atomic tx + `finalizePrimaryAdminActivation` | Central: `dairy_admin_invitations`, `users`, `organizations`; Tenant: `users` (best-effort) | W | — | Dairy व Primary Admin `ACTIVE`; token `CONSUMED` |

### 1.2 Dashboard, Health, Monitoring, Alerts & Audit (`super-admin.routes.ts`)

| Function ID | Frontend Action | API Method & Route | Auth Middleware | Backend Logic / Service | DB Entity (Central / Tenant) | R/W | Audit Event | Downstream Effect |
|---|---|---|---|---|---|---|---|---|
| `SA-DSH-001`..`003` | Dashboard KPIs | `GET /super-admin/dashboard/metrics` | `STAFF` | `superAdminRepo.getDashboardMetrics` | Central: `organizations`, `users`, `platform_alerts`, `central_hardware_inventory`, `amc_subscriptions` | R | — | 8 KPI कार्ड्स (`activeAmcSubscriptions` फक्त `status='ACTIVE'` मोजते) |
| `SA-DSH-004` | Dashboard Charts | `GET /super-admin/dashboard/analytics` | `STAFF` | `superAdminRepo.getGlobalAnalytics` | Central: `organizations`, `dairy_database_mappings`, `amc_subscriptions` | R | — | Charts व trend डेटा |
| `SA-MON-001` | Cluster Health | `GET /super-admin/health` | `STAFF` | `superAdminRepo.getSystemHealth` | Central: Control DB ping + pool stats | R | — | `syncMetrics`/`onlineHardwareUnits` = `null`, `activeIncidents=[]` |
| `SA-ALT-001` | Alerts यादी | `GET /super-admin/alerts` | `STAFF` | `superAdminRepo.listAlerts` | Central: `platform_alerts` | R | — | Topbar bell व `/alerts` |
| `SA-ALT-002` | Alert Acknowledge | `POST /super-admin/alerts/:id/acknowledge` | `STAFF` | `superAdminRepo.acknowledgeAlert` | Central: `platform_alerts`, `platform_audit_logs` | W | `ALERT_ACKNOWLEDGED` (Bug: role hardcoded `SUPER_ADMIN`) | SSE + badge अद्ययावत |
| `SA-ALT-003` | Alert Resolve | `POST /super-admin/alerts/:id/resolve` | `STAFF` | `superAdminRepo.resolveAlert` | Central: `platform_alerts`, `platform_audit_logs` | W | `ALERT_RESOLVED` (Bug: `resolutionNotes` फक्त audit/SSE मध्ये!) | Alert `RESOLVED` |
| `SA-AUD-001`..`003` | Audit Logs पहा / Filter | `GET /super-admin/audit` | `STAFF` | `superAdminRepo.getAuditLogs` (`limit<=100`) | Central: `platform_audit_logs` | R | — | Read-only तपासणी व CSV export (client) |
| `SA-AUD-004` | Direct Audit Write Block | `POST /super-admin/audit` | `SA` | Inline guard | काहीही नाही | — | — | नेहमी `403 AUDIT_DIRECT_WRITE_FORBIDDEN` |
| `SA-SET-001` | Platform Settings | `GET /super-admin/settings` | `STAFF` | `superAdminRepo.getPlatformSettings` | Env/config inspection (read-only) | R | — | SMS/Email/WhatsApp/FCM स्थिती (UI SMS badge hardcoded!) |
| `SA-RPT-001`..`003` | Report तयार करा | `POST /super-admin/reports/generate` | `STAFF` | `superAdminRepo.generateReport` | Central: `organizations`, `users`, `platform_audit_logs`, `amc_subscriptions` | R | — | Bug: `sync_health` fallthrough Primary Admins देतो |

### 1.3 Dairy Management & Locations (`dairies.routes.ts`, `super-admin.routes.ts`)

| Function ID | Frontend Action | API Method & Route | Auth Middleware | Backend Logic / Service | DB Entity (Central / Tenant) | R/W | Audit Event | Downstream Effect |
|---|---|---|---|---|---|---|---|---|
| `SA-LOC-001` | Public Discovery | `GET /dairies/nearby` | `PUBLIC` | `GetNearbyDairiesUseCase` | Central: `organizations` (`ACTIVE` only) | R | — | Farmer/Buyer App शोध |
| `SA-DM-001` | Dairy यादी | `GET /dairies` | `STAFF` | `queryDairyDirectory` | Central: `organizations`, `users`, `dairy_database_mappings` | R | — | Directory व filter counts |
| — (API only) | Tenant DB यादी | `GET /dairies/tenant-databases` | `STAFF` | `dairies.routes.ts` | Central: `dairy_database_mappings` | R | — | UI जोडलेले नाही |
| `SA-DM-005` | Dairy तपशील | `GET /dairies/:id` | `OWN_OR_SA` (`STAFF` किंवा `own`) | `queryDairyDirectory` | Central: `organizations`, `users`, `dairy_database_mappings` | R | — | Hardware/Sync summary hardcoded `0`/`UNKNOWN` |
| `SA-DM-003` | Create Dairy | `POST /dairies` | `SA` | Create org/admin/invitation + `tenantDbManager.provisionTenantDatabase` + `syncTenantFoundationData` + Email | Central: `organizations`, `users`, `dairy_admin_invitations`, `dairy_database_mappings`, `platform_audit_logs`; Tenant: **65 operational migrations** + foundation sync | W | `DAIRY_CREATED` | नवीन physical DB + Primary Admin invite + Main Center |
| `SA-DM-006` | Resend Activation Invite | `POST /dairies/invitations/resend` | `SA` | जुना token `REVOKED` + नवीन hash + Email | Central: `dairy_admin_invitations` | W | **नाही (Gap)** | जुनी लिंक रद्द; नवीन ईमेल |
| `SA-DM-007` | Direct Activate Admin | `POST /dairies/:id/activate-admin` | `SA` | Root override + tenant sync | Central: `users`, `organizations`, `platform_audit_logs`; Tenant: `users` | W | `PRIMARY_ADMIN_ACTIVATED_BY_SUPER_ADMIN` | Admin login सुरू |
| `SA-DM-008` | Retry Provisioning | `POST /dairies/:id/retry-provisioning` | `SA` | `provisionTenantDatabase` + `syncTenantFoundationData` | Central: `dairy_database_mappings`; Tenant: schema + foundation | W | — | Failed provisioning दुरुस्ती |
| — (API only) | Sync Foundation | `POST /dairies/:id/sync-foundation` | `SA` | `syncTenantFoundationData` | Central → Tenant foundation tables | W | — | UI बटण नाही |
| `SA-DM-009` | Tenant Config Save | `PATCH /dairies/:id/config` | `SA` किंवा `OWN` Dairy Admin | `dairies.routes.ts` (फक्त timezone/shift/measurement) | Central: `organizations` (`timezone`, `morning_shift_*`) | W | **नाही (Gap)** | Bug: `locale`, `allowSelfRegistration`, `offlineSyncGracePeriodHours`, 3 flags drop होतात |
| `SA-DM-009` | Measurement Config Read | `GET /dairies/:id/measurement-config` | `STAFF` किंवा `OWN` | `dairyMeasurementConfigService` | Central: measurement config | R | — | Capture rules UI |
| `SA-DM-009` | Measurement Config Save | `PUT /dairies/:id/measurement-config` | `SA` किंवा `OWN` Dairy Admin | `DairyMeasurementConfigUpdateSchema` | Central: measurement config | W | — | Rate chart axes validation परिणाम |
| `SA-LOC-002` | Location Update | `PATCH /dairies/:id/location` | `SA` किंवा `OWN` Dairy Admin | `dairies.routes.ts` | Central: `organizations` (`latitude`, `longitude`, `address_*`, `place_id`) | W | **नाही (Gap)** | `/dairies/nearby` त्वरित बदलतो |
| `SA-DM-010` | Suspend Dairy | `POST /dairies/:id/suspend` | `SA` | `dairies.routes.ts` (`DF-PLATFORM` blocked) | Central: `organizations.status='SUSPENDED'`, `platform_audit_logs` | W | `DAIRY_SUSPENDED` | Bug: `suspension_reason`/`suspended_at` column वर जतन होत नाहीत; Admin login व nearby बंद |
| `SA-DM-011` | Reactivate Dairy | `POST /dairies/:id/reactivate` | `SA` | `dairies.routes.ts` | Central: `organizations.status='ACTIVE'`, `platform_audit_logs` | W | `DAIRY_REACTIVATED` | पुन्हा login व nearby सुरू |
| `SA-DM-012` | Deprovision Dairy | `DELETE /dairies/:id/deprovision` (alias `DELETE /dairies/:id`) | `SA` | `deprovisionDairyHandler` (`DF-PLATFORM` blocked) | Central: `organizations` इ. cleanup + Tenant DB drop/deprovision | W/D | **नाही (Gap — route मधून audit नाही)** | कायमचे हटवणे (अपरिवर्तनीय!) |
| `SA-DM-020` | Test Purge (non-prod blocked) | `DELETE /dairies/{admin/by-phone,purge/phone}/:phone` | `NODE_ENV==='test'` + `SA` | `purgeAdminByPhoneHandler` | Central/Tenant synthetic cleanup | D | — | Prod/Staging वर नेहमी `403` |
| — (API only) | Bank Details Read | `GET /super-admin/dairies/:id/bank-details` | `STAFF` | `superAdminRepo.getDairyBankDetails` | Central: `dairy_bank_details` (masked) | R | — | UI नाही |
| — (API only) | Bank Details Save | `PUT /super-admin/dairies/:id/bank-details` | `SA` | `superAdminRepo.saveDairyBankDetails` (encrypted) | Central: `dairy_bank_details`, `platform_audit_logs` | W | बँक नोंद audit | UI नाही |
| `SA-AMC-009` | AMC Entitlement Check | `GET /dairies/:id/entitlement` | `STAFF` किंवा `OWN` | `amcEntitlementService.getDairyEntitlement` | Central: `amc_subscriptions`, `amc_plans` | R | — | Dairy/Collection app entitlement gate |

### 1.4 DFarm Central Store Products & Orders (`central-store.routes.ts`, `central-orders.routes.ts`)

| Function ID | Frontend Action | API Method & Route | Auth Middleware | Backend Logic / Service | DB Entity (Central) | R/W | Audit Event | Downstream Effect |
|---|---|---|---|---|---|---|---|---|
| `SA-CS-001` | Store Locations | `GET /platform/central-store/locations` | `STAFF` + `PERM(central_store:read\|manage)` | `centralStoreService.listLocations` | `central_store_inventory_locations` | R | — | Product create location default |
| `SA-CS-002` | Categories List | `GET /platform/central-store/categories` | `STAFF` + `PERM(central_store:read\|manage)` | `centralStoreService.listCategories` | `central_store_categories` | R | — | Dropdown options |
| — (API only) | Category Create | `POST /platform/central-store/categories` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.createCategory` | `central_store_categories`, `central_store_audit_events` | W | Central store audit | UI modal नाही |
| `SA-CS-001` | Products List | `GET /platform/central-store/products` | `STAFF` + `PERM(central_store:read\|manage)` | `centralStoreService.listProducts` | `central_store_products` | R | — | Table + filters |
| `SA-CS-003` | Product Create | `POST /platform/central-store/products` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.createProduct` (forged org rejected) | `central_store_products`, `central_store_stock_movements`, `central_store_audit_events` | W | Central store audit | `openingStock=0` ⇒ `OUT_OF_STOCK` |
| `SA-CS-004` | Product Detail | `GET /platform/central-store/products/:productId` | `STAFF` + `PERM(central_store:read\|manage)` | `centralStoreService.getProductById` | `central_store_products` | R | — | Modal prefill |
| `SA-CS-004` | Product Metadata Edit | `PATCH /platform/central-store/products/:productId` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.updateProduct` (version check) | `central_store_products`, `central_store_audit_events` | W | Central store audit | SKU locked; optimistic lock `409` |
| `SA-CS-005` | Price Update | `PATCH /platform/central-store/products/:productId/price` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.updatePrice` | `central_store_products`, `central_store_audit_events` | W | Central store audit | नवीन Buyer checkouts वर परिणाम |
| `SA-CS-006` | Stock Adjust | `PATCH /platform/central-store/products/:productId/stock` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.adjustStock` (`expectedVersion`) | `central_store_products`, `central_store_stock_movements`, `central_store_audit_events` | W | Central store audit | Two-tab conflict ⇒ `409` |
| `SA-CS-007` | Availability Toggle | `PATCH /platform/central-store/products/:productId/availability` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.updateAvailability` | `central_store_products`, `central_store_audit_events` | W | Central store audit | Buyer cart eligibility |
| `SA-CS-008` | Visibility Toggle | `PATCH /platform/central-store/products/:productId/visibility` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.updateVisibility` | `central_store_products`, `central_store_audit_events` | W | Central store audit | Buyer catalog visibility |
| `SA-CS-008` | Active Status Toggle | `PATCH /platform/central-store/products/:productId/status` | `STAFF` + `PERM(central_store:manage)` | `centralStoreService.updateActiveStatus` | `central_store_products`, `central_store_audit_events` | W | Central store audit | Soft deactivate/activate |
| `SA-CS-010` | Image Upload | `POST /platform/central-store/products/:productId/image` | `STAFF` + `PERM(central_store:manage)` | `uploadProductImage` → `ProductImageStorage` | `central_store_products` + Supabase/Local bucket | W | Central store audit | SVG / >5MB नाकारले जाते |
| `SA-CS-010` | Signed Image Serve | `GET /platform/central-store/images/:productId?token=...` | `PUBLIC` (signed HMAC token) | `getSignedImageBinary` | `ProductImageStorage` | R | — | `nosniff`, private cache 300s |
| `SA-CS-011` | Stock Movements | `GET /platform/central-store/products/:productId/movements` | `STAFF` + `PERM(central_store:read\|manage)` | `centralStoreService.listStockMovements` | `central_store_stock_movements` | R | — | Stock ledger history |
| `SA-CO-001` | Delivery Policy Read | `GET /platform/central-store/delivery-policy` | `STAFF` + `PERM(central_orders:read\|manage)` | `buyerDeliveryPolicyService.getPolicy` | `buyer_seller_delivery_policies` | R | — | Default fail-closed (`deliveryEnabled=false`) |
| `SA-CO-002` | Delivery Policy Save | `PUT /platform/central-store/delivery-policy` | `STAFF` + `PERM(central_orders:manage)` | `buyerDeliveryPolicyService.upsertPolicy` | `buyer_seller_delivery_policies` | W | — | PIN code सेवाक्षमता, COD/Online/Tax/Slots |
| `SA-CO-003` | Central Orders List | `GET /platform/central-store/orders` | `STAFF` + `PERM(central_orders:read\|manage)` | `buyerOrderService.listCentralOrders` | `buyer_seller_orders`, `buyer_checkouts` | R | — | केवळ `DFARM_STORE` orders |
| `SA-CO-004` | Order Detail | `GET /platform/central-store/orders/:orderId` | `STAFF` + `PERM(central_orders:read\|manage)` | `buyerOrderService.getCentralOrderDetail` | `buyer_seller_orders`, `buyer_order_items`, `buyer_order_status_history`, `buyer_payment_*` | R | — | Dairy order ⇒ `404` |
| `SA-CO-005`..`006` | Order Status / Reject | `POST /platform/central-store/orders/:orderId/status` | `STAFF` + `PERM(central_orders:manage)` | `buyerOrderService.transitionOrderStatus` | `buyer_seller_orders`, `buyer_order_status_history`, `buyer_inventory_reservations`, `central_store_products` | W | Status history | Reject/Cancel ने reserved stock परत |
| `SA-CO-007` | COD Collected | `POST /platform/central-store/orders/:orderId/cod-collected` | `STAFF` + `PERM(central_orders:manage)` | `buyerOrderService.confirmCodCollection` | `buyer_seller_orders`, `buyer_payment_transactions`, `buyer_payment_allocations` | W | Payment status | Idempotent |
| — (API only) | Initiate Refund | `POST /platform/central-store/orders/:orderId/refund` | `STAFF` + `PERM(central_orders:manage)` | `buyerPaymentService.initiateRefund` | `buyer_refunds` (`idempotencyKey`) | W | — | UI बटण नाही |
| — (API only) | Notifications List | `GET /platform/central-store/notifications` | `STAFF` + `PERM(central_orders:read\|manage)` | `buyerNotificationService.listForPlatform` | `buyer_notification_outbox` | R | — | UI नाही |
| `SA-CO-009` | Run Subscriptions | `POST /platform/central-store/scheduler/run-subscriptions` | `STAFF` + `PERM(central_orders:manage)` | `platformSchedulerCoordinator.runBuyerSubscriptionsSweepOnce` | `buyer_subscriptions`, `buyer_subscription_executions`, `buyer_seller_orders` | W | — | आजचे subscription orders |
| `SA-CO-010` | Release Expired | `POST /platform/central-store/scheduler/release-expired` | `STAFF` + `PERM(central_orders:manage)` | `platformSchedulerCoordinator.runBuyerExpiredReservationsSweepOnce` | `buyer_inventory_reservations`, `central_store_products` | W | — | अडकलेला स्टॉक मोकळा |
| — (API only) | Scheduler Health | `GET /platform/central-store/scheduler/status` | `STAFF` + `PERM(central_orders:read\|manage)` | `platformSchedulerCoordinator.getHealthSnapshot` | In-memory scheduler snapshot | R | — | UI नाही |

### 1.5 Tenant Database Manager (`tenant-database.routes.ts` — दुहेरी Mount)

> **Dual Mount Paths (`SOURCE VERIFIED`):**  
> 1) `/api/v1/super-admin/tenants/:dairyId/database/*` (Frontend हे वापरते)  
> 2) `/api/v1/dairies/:dairyId/database/*` (Alias — समान middleware `authenticate`, `authorizeRoles('SUPER_ADMIN', 'PLATFORM_OPERATOR')`)

| Function ID | Frontend Action | Relative Route | Auth | Backend Method | DB Entity | R/W | Audit Event | Downstream / Notes |
|---|---|---|---|---|---|---|---|---|
| `SA-DB-001` | Overview | `GET /overview` | `STAFF` | `tenantDbControlService.getDatabaseOverview` | Central `dairy_database_mappings` + Tenant DB catalog | R | — | Health, schema version |
| `SA-DB-002` | Tables यादी | `GET /tables` | `STAFF` | `listTables` (`TABLE_CLASSIFICATION`) | Tenant `information_schema` | R | — | Unknown table fail-closed `READ_ONLY` |
| `SA-DB-003` | Schema पाहणे | `GET /tables/:tableName/schema` (alias `/tables/:tableName`) | `STAFF` | `getTableSchema` | Tenant `information_schema` | R | — | Columns, PK, FK |
| `SA-DB-004` | Records Explorer | `GET /tables/:tableName/records` | `STAFF` | `getTableRecords` | Tenant table (Cat D masked) | R | — | UI `recordSearch` फक्त current page filter करतो |
| `SA-DB-004` | Single Record | `GET /tables/:tableName/records/:recordId` | `STAFF` | `getRecordById` | Tenant table | R | — | 404 if missing |
| `SA-DB-005` | Controlled Insert | `POST /tables/:tableName/records` | `SA` | `insertRecord` | Tenant table + Central `platform_audit_logs` | W | DB control audit | Cat C/D blocked (Bug: Cat B direct CRUD उघडे!) |
| `SA-DB-006` | Controlled Update | `PUT /tables/:tableName/records/:recordId` | `SA` | `updateRecord` | Tenant table + Central `platform_audit_logs` | W | DB control audit | Cat C/D blocked |
| `SA-DB-007` | Controlled Soft Delete | `DELETE /tables/:tableName/records/:recordId` | `SA` | `deleteRecord` | Tenant table + Central `platform_audit_logs` | W/D | DB control audit | Cat C/D blocked |
| `SA-DB-008` | Verify Connection | `POST /actions/verify-connection` | `STAFF` | `verifyConnection` | Tenant DB ping | R | — | Latency & connectivity |
| `SA-DB-009` | Validate Schema | `POST /actions/validate-schema` | `STAFF` | `validateSchema` | Tenant DB catalog vs expected | R | — | Drift तक्ता |
| `SA-DB-010` | Migration History | `GET /migrations` | `STAFF` | `getMigrationHistory` | Tenant DB (`customers` existence check मात्र!) | R | — | UI hardcoded "37" (वास्तविक 65) |
| `SA-DB-011` | Retry Provisioning | `POST /actions/retry-provisioning` | `SA` | `provisionTenantDatabase` + `syncTenantFoundationData` | Central `dairy_database_mappings` + Tenant schema | W | — | Center sync |
| `SA-DB-012` | Reconcile Mapping | `POST /actions/reconcile-mapping` | `SA` | Inline SQL `UPDATE last_verified_at` | Central `dairy_database_mappings` | W | — | Bug: `provisioning_status` बदलत नाही (no-op) |

### 1.6 Admins, Policies, Hardware, AMC, Support & Queue (`super-admin.routes.ts`)

| Function ID | Frontend Action | API Method & Route | Auth | Backend Method | DB Entity (Central / Tenant) | R/W | Audit Event | Downstream / Notes |
|---|---|---|---|---|---|---|---|---|
| `SA-ADM-001` | Dairy Admins यादी | `GET /super-admin/admins` | `STAFF` | `getAllDairyAdmins` | Central: `users`, `organizations`, `dairy_admin_invitations` | R | — | `disabled` filter mismatch |
| `SA-ADM-002` | Platform Users यादी | `GET /super-admin/users` | `STAFF` | `getPlatformUsers` | Central: `users` | R | — | `/admins` tab 2 व `/platform-access` |
| `SA-ADM-003` | Create Operator | `POST /super-admin/users` | `SA` | `createPlatformUser` | Central: `users`, `platform_audit_logs` | W | `PLATFORM_USER_CREATED` (duplicate → `409`) | Login सक्षम |
| `SA-RP-001` | Rate Policies List | `GET /super-admin/policies/rate` | `STAFF` | `listGlobalRatePolicies` | Central: `global_rate_policies`, `global_rate_policy_versions` | R | — | Reference benchmarks |
| `SA-RP-002` | Rate Policy Create | `POST /super-admin/policies/rate` | `SA` | `createGlobalRatePolicy` | Central: `global_rate_policies`, `platform_audit_logs` | W | Policy audit | Bug: UI `STATUTORY_MINIMUM` vs DB CHECK |
| `SA-RP-003` | Rate Draft Version | `POST /super-admin/policies/rate/:id/versions` | `SA` | `createGlobalRatePolicyVersion` | Central: `global_rate_policy_versions` | W | Policy audit | `effectiveTo >= effectiveFrom` |
| `SA-RP-004` | Rate Publish | `POST /super-admin/policies/rate/:id/versions/:vId/publish` | `SA` | `publishGlobalRatePolicyVersion` | Central: `global_rate_policy_versions` | W | Policy audit | Bug: `AND status='DRAFT'` guard नाही |
| `SA-FS-001` | FAT/SNF List | `GET /super-admin/policies/fat-snf` | `STAFF` | `listGlobalFatSnfPolicies` | Central: `global_fat_snf_adjustment_policies`, `..._versions` | R | — | Reference benchmarks |
| `SA-FS-002` | FAT/SNF Create | `POST /super-admin/policies/fat-snf` | `SA` | `createGlobalFatSnfPolicy` | Central: `global_fat_snf_adjustment_policies` | W | Policy audit | Unique `policy_code` |
| `SA-FS-003` | FAT/SNF Draft Version | `POST /super-admin/policies/fat-snf/:id/versions` | `SA` | `createGlobalFatSnfPolicyVersion` | Central: `global_fat_snf_adjustment_policy_versions` | W | Policy audit | UI SNF editor मध्ये `bonusPerPoint` गहाळ |
| `SA-FS-004` | FAT/SNF Publish | `POST /super-admin/policies/fat-snf/:id/versions/:vId/publish` | `SA` | `publishGlobalFatSnfPolicyVersion` | Central: `global_fat_snf_adjustment_policy_versions` | W | Policy audit | Bug: `AND status='DRAFT'` guard नाही |
| `SA-HW-001` | Hardware List | `GET /super-admin/hardware` | `STAFF` | `listHardware` | Central: `central_hardware_inventory` | R | — | `dairyFilter` ला dropdown नाही |
| `SA-HW-002` | Register Device | `POST /super-admin/hardware` | `SA` | `registerHardware` | Central: `central_hardware_inventory`, `platform_audit_logs` | W | Hardware audit | Duplicate serial → `409` |
| `SA-HW-003` | Assign Device | `POST /super-admin/hardware/:id/assign` | `SA` | `assignHardware` | Central: `central_hardware_inventory`, `hardware_assignment_history` | W | Hardware audit | Dairy सोबत जोडणी |
| `SA-HW-004` | Unassign Device | `POST /super-admin/hardware/:id/unassign` | `SA` | `unassignHardware` | Central: `central_hardware_inventory`, `hardware_assignment_history` | W | Hardware audit | परत stock मध्ये |
| `SA-HW-005` | Status Change | `PATCH /super-admin/hardware/:id/status` | `SA` | `updateHardwareStatus` | Central: `central_hardware_inventory` | W | Hardware audit | Gap: unallocated → `ASSIGNED` guard नाही |
| `SA-AMC-001` | AMC Plans List | `GET /super-admin/amc/plans` | `STAFF` | `listAmcPlans` | Central: `amc_plans` | R | — | — |
| `SA-AMC-002` | Create AMC Plan | `POST /super-admin/amc/plans` | `SA` | `createAmcPlan` | Central: `amc_plans`, `amc_policy_audit_logs` | W | AMC policy audit | `AmcPlanPolicySchema` validated |
| — (API only) | Plan Policy Update | `PATCH /super-admin/amc/plans/:id/policy` | `SA` | `updateAmcPlanPolicy` | Central: `amc_plans`, `amc_policy_audit_logs` | W | AMC policy audit | UI बटण नाही |
| `SA-AMC-003` | Subscriptions List | `GET /super-admin/amc/subscriptions` | `STAFF` | `listAmcSubscriptions` | Central: `amc_subscriptions` | R | — | — |
| `SA-AMC-004` | Create Subscription | `POST /super-admin/amc/subscriptions` | `SA` | `createAmcSubscription` | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | `activateImmediately` पर्यायी |
| `SA-AMC-005` | Activate Sub | `POST /super-admin/amc/subscriptions/:id/activate` | `SA` | `activateAmcSubscriptionManually` | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | Entitlement बदलतो |
| `SA-AMC-006` | Verify Razorpay | `POST /super-admin/amc/subscriptions/:id/verify-payment` | `SA` | `verifyAmcPayment` (HMAC) | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | फक्त SaaS/AMC साठी! |
| `SA-AMC-007` | Sub Policy Override | `PATCH /super-admin/amc/subscriptions/:id/policy` | `SA` | `updateAmcSubscriptionPolicy` | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | `expiryDate` / grace override |
| `SA-AMC-008` | Suspend Sub | `POST /super-admin/amc/subscriptions/:id/suspend` | `SA` | `suspendAmcSubscription` | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | कारण ≥3 अक्षरे |
| `SA-AMC-008` | Reactivate Sub | `POST /super-admin/amc/subscriptions/:id/reactivate` | `SA` | `reactivateAmcSubscription` | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | `extendExpiryDate` पर्यायी |
| `SA-AMC-008` | Close Sub | `POST /super-admin/amc/subscriptions/:id/close` | `SA` | `closeAmcSubscription` | Central: `amc_subscriptions`, `amc_policy_audit_logs` | W | AMC policy audit | कारण ≥3 अक्षरे |
| `SA-AMC-010` | AMC Audit List | `GET /super-admin/amc/audit` | `STAFF` | `listAmcAuditLogs` | Central: `amc_policy_audit_logs` | R | — | `platform_audit_logs` पेक्षा वेगळा table |
| `SA-SUPA-001` | Active Support Session | `GET /super-admin/support/active` | `STAFF` | `getActiveSupportSession` | Central: `support_diagnostic_sessions` | R | — | Topbar pulse banner |
| `SA-SUPA-002` | All Support Sessions | `GET /super-admin/support/sessions` | `STAFF` | `getAllSupportSessions` | Central: `support_diagnostic_sessions` | R | — | History table |
| `SA-SUPA-003` | Request Session | `POST /super-admin/support/sessions` | `SA` | `requestSupportSession` | Central: `support_diagnostic_sessions`, `platform_audit_logs` | W | Support audit | Bug: UI scope vs `033` DB CHECK mismatch! |
| `SA-SUPA-004` | Revoke Session | `POST /super-admin/support/sessions/:id/revoke` | `SA` | `revokeSupportSession` | Central: `support_diagnostic_sessions`, `platform_audit_logs` | W | Support audit | त्वरित बंद |
| `SA-SUPQ-001` | Support Queue List | `GET /super-admin/support-tickets` | `STAFF` | `supportHelpdeskService.listPlatformEscalatedTickets` | Tenant DBs: `dairy_support_tickets` (escalated मात्र) | R | — | Financial डेटाशिवाय isolated |
| `SA-SUPQ-002` | Ticket Detail | `GET /super-admin/support-tickets/:organizationId/:ticketId` | `STAFF` | `getPlatformTicketDetail` | Tenant: `dairy_support_tickets`, `..._comments`, `..._history`, `..._attachments` | R | — | Cross-org isolation |
| `SA-SUPQ-003` | Ticket Reply | `POST /super-admin/support-tickets/:organizationId/:ticketId/reply` | `STAFF` | `replyFromPlatformSupport` | Tenant: `dairy_support_ticket_comments`, `..._history`, `..._notifications_log` | W | Ticket history | Dairy Admin ला उत्तर |
| `SA-SUPQ-004` | Ticket Escalate | `POST /super-admin/support-tickets/:organizationId/:ticketId/escalate` | `STAFF` | `escalatePlatformTeam` | Tenant: `dairy_support_tickets`, `..._history` | W | Ticket history | Tier वाढते |
| `SA-SUPQ-005` | Ticket Resolve | `POST /super-admin/support-tickets/:organizationId/:ticketId/resolve` | `STAFF` | `resolvePlatformTicket` | Tenant: `dairy_support_tickets`, `..._history` | W | Ticket history | `resolutionNote` जतन |

---

## 2. Database Migration Catalog Summary (`packages/database/src/catalog.ts`, `SOURCE VERIFIED`)

- एकूण migrations: **86** (`CONTROL_PLANE=19`, `TENANT_OPERATIONAL=55`, `SHARED=10`, `QUARANTINE=1`: `031_remove_dairy_admin_7507495615.sql`).
- Active tracks: **Control Plane = 29**, **Tenant Operational = 65**.
- `TenantDatabaseManagerPage.tsx` मध्ये दिसणारा **"37 Versioned Migrations"** आकडा हा hardcoded असून प्रत्यक्ष catalog शी जुळत नाही.

---

## 3. External Integrations तपशील (`SOURCE VERIFIED`)

| Integration | स्रोतातील फाइल | का गरजेचे आहे | कोणते Function ट्रिगर करते | पाठवलेला डेटा | अपेक्षित प्रतिसाद / अयशस्वीता | Sync / Async | सुरक्षित QA चाचणी पद्धत |
|---|---|---|---|---|---|---|---|
| **Dove SMS / ExpertSkill** | `DoveSmsService.ts`, `DoveOtpService.ts` | Super Admin login व Primary Admin activation साठी SMS OTP पाठवणे | `SA-AUTH-001`, `SA-AUTH-009` | Phone, DLT template संदेश, OTP | Provider message ID; अयशस्वी झाल्यास retry/error | Sync API call | **Uncontrolled खरे SMS पाठवू नका!** `NODE_ENV=test` / staging sandbox किंवा फक्त मंजूर QA mobile वापरा. |
| **Email Providers** (Brevo / Gmail OAuth2 / Resend / SMTP) | `EmailService.ts` | Primary Admin invitation व activation link ईमेलने पाठवणे | `SA-DM-003`, `SA-DM-006` | Recipient email, dairy name/code, activation URL (hashed token DB मध्ये) | `delivery_status` (`SENT`/`FAILED`), message ID; SMTP Render Free Tier वर अवरोधित (ports 25/465/587) | Best-effort / Sync during create/resend | फक्त QA catch-all inbox वापरा; खऱ्या ग्राहकांचे ईमेल वापरू नका. |
| **Google Maps JS API** | `DairyLocationPicker.tsx` | Dairy पत्ता शोधणे व `latitude`/`longitude`/`placeId` पिन निवडणे | `SA-DM-003`, `SA-LOC-002` | Search address string, coordinates | Geocoded address + pin; API key नसल्यास manual offline fallback | Client-side interactive | Invalid key/offline नेटवर्कमध्ये manual coordinates चाचणी करा (`TC-LOC-004`). |
| **Razorpay HMAC Verification** | `PostgresSuperAdminRepository.verifyAmcPayment` | केवळ DFarm **SaaS / AMC** सबस्क्रिप्शन पेमेंटची स्वाक्षरी पडताळणे | `SA-AMC-006` | `razorpayPaymentId`, `razorpaySignature` (`RAZORPAY_KEY_SECRET` वापरून HMAC) | Valid असल्यास AMC `ACTIVE`; invalid ⇒ `400`. (शेतकरी दूध पेमेंटसाठी निषिद्ध!) | Sync | खरा payment करू नका! फक्त QA test signature/mock वापरा. |
| **Supabase / Local Object Storage** | `ProductImageStorage.ts` | Central Store उत्पादनांचे फोटो साठवणे व signed URL द्वारे देणे | `SA-CS-010` | `filename`, `mimeType`, base64 bytes (max 5MB, SVG blocked) | Storage path + signed token URL; अयशस्वी ⇒ `400`/`500` | Sync | लहान synthetic PNG/JPEG वापरा (`TC-CS-005`). |
| **PostgreSQL Control Plane + Dynamic Tenant DBs** | `TenantDatabaseManager.ts` | प्रत्येक Dairy साठी स्वतंत्र भौतिक डेटाबेस तयार व व्यवस्थापित करणे | `SA-DM-003`, `SA-DM-008`, `SA-DB-*` | Dairy code/ID, DDL migrations | `provisioning_status='ACTIVE'`; अयशस्वी ⇒ error recorded + retry | Sync during create / retry | फक्त `DFARM_QA_MANUAL_` synthetic Dairy वापरा; नंतर approved deprovision नेच स्वच्छ करा. |
| **WhatsApp Cloud API & FCM** (Standby/Optional) | `getPlatformSettings()` | पर्यायी सूचना चॅनेल्सची स्थिती दाखवणे | `SA-SET-001` | Config presence check फक्त (`WHATSAPP_ENABLED`, `FCM_SERVICE_ACCOUNT_JSON`) | Configured / Standby badge | Read-only status | या पोर्टलवरून थेट संदेश जात नाहीत. |

---

## 4. मंजूर Read-Only Database Verification पद्धती

1. **कधीही उत्पादन (Production) DB वर `INSERT`/`UPDATE`/`DELETE`/`DROP` चालवू नका.**
2. मंजूर **QA Read-Only Viewer / Supabase Read-Only SQL Editor / Tenant DB Manager UI** वापरा.
3. प्रत्येक चाचणीनंतर फक्त खालील तपासा (read-only):
   - Dairy तयार/सस्पेंड/रीॲक्टिव्हेट: `organizations` (`id`, `code`, `status`, `primary_admin_activated`, `has_own_shop`, `timezone`), `dairy_database_mappings` (`provisioning_status`, `database_name`, `last_verified_at`), `dairy_admin_invitations` (`status`, `delivery_status`, `expires_at` — **token hash शेअर करू नका**).
   - Audit पुरावा: `platform_audit_logs` (`action`, `entity_type`, `actor_role`, `created_at`) आणि AMC साठी `amc_policy_audit_logs`.
   - Central Store / Orders: `central_store_products` (`stock_quantity`, `version`, `visibility_status`, `availability_status`), `central_store_stock_movements`, `buyer_seller_orders` (`order_status`, `payment_status`), `buyer_inventory_reservations`.
   - Support Access & Alerts: `support_diagnostic_sessions` (`authorized_scope`, `status`), `platform_alerts` (`status`, `acknowledged_at`, `resolved_at`).
4. कोणतीही वैयक्तिक माहिती (मोबाईल, ईमेल, बँक क्रमांक) स्क्रीनशॉट किंवा Defect report मध्ये mask करूनच जोडा.
