import { Router } from 'express';
import { InventoryController } from './inventory.controller.js';
import { authenticate } from '../../middleware/authenticate.js';
import { UserRole } from '@dfarm/shared-types';
import { ForbiddenError } from '../../shared/errors/app-error.js';
export const inventoryRouter = Router();
// All inventory routes require authentication
inventoryRouter.use(authenticate);
inventoryRouter.use((req, _res, next) => {
    if (req.auth?.role === UserRole.MILK_BUYER) {
        return next(new ForbiddenError('Milk Buyer accounts cannot access feed inventory administration endpoints.', 'STAFF_ROLE_REQUIRED'));
    }
    next();
});
// Inventory
inventoryRouter.get('/', InventoryController.getInventory);
inventoryRouter.get('/movements', InventoryController.getMovements);
inventoryRouter.post('/adjustments', InventoryController.adjustStock);
inventoryRouter.post('/transfers', InventoryController.transferStock);
inventoryRouter.get('/reports', InventoryController.getReports);
//# sourceMappingURL=inventory.routes.js.map