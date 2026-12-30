import { buyerApi } from '../features/buyer/buyerApi';
import { apiClient } from '../services/api-client';
import { BUYER_PERMISSION_KEYS } from '../features/auth/unified/permissions';
import { evaluateRouteAccess } from '../features/auth/unified/routeGuard';

jest.mock('../services/api-client', () => ({
  API_BASE_URL: 'https://example.test/api/v1',
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

const mockedClient = apiClient as jest.Mocked<typeof apiClient>;

describe('Prompt 5: Buyer Orders, Checkout & Subscriptions API Contracts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exposes checkout, orders, notifications read, and subscription endpoints on buyerApi', async () => {
    mockedClient.post.mockResolvedValue({ data: { data: { ok: true } } });
    mockedClient.get.mockResolvedValue({ data: { data: [] } });

    await buyerApi.getCheckoutQuote({
      addressId: 'addr-1',
      items: [{ ownershipType: 'DAIRY_MILK', productId: 'cow-1', quantity: 2 }],
    });
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/checkout/quote', expect.objectContaining({ addressId: 'addr-1' }));

    await buyerApi.placeCheckout({
      idempotencyKey: 'chk-1234',
      addressId: 'addr-1',
      items: [{ ownershipType: 'DFARM_STORE', productId: 'ghee-1', quantity: 1 }],
      paymentMethod: 'COD',
    });
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/checkout/place', expect.objectContaining({ idempotencyKey: 'chk-1234', paymentMethod: 'COD' }));

    await buyerApi.listCheckouts();
    expect(mockedClient.get).toHaveBeenCalledWith('/buyer/checkouts');

    await buyerApi.cancelOrder('ord-1', 'Changed mind');
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/orders/ord-1/cancel', { reason: 'Changed mind' });

    await buyerApi.markNotificationRead('n-1');
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/notifications/n-1/read');

    await buyerApi.createSubscription({
      sourceType: 'DAIRY_MILK',
      productId: 'cow-1',
      quantity: 1,
      frequency: 'DAILY',
      addressId: 'addr-1',
      startDate: '2027-01-01',
    });
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/subscriptions', expect.objectContaining({ frequency: 'DAILY' }));

    await buyerApi.pauseSubscription('sub-1');
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/subscriptions/sub-1/pause');

    await buyerApi.resumeSubscription('sub-1');
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/subscriptions/sub-1/resume');

    await buyerApi.skipSubscriptionDate('sub-1', '2027-01-02');
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/subscriptions/sub-1/skip', { date: '2027-01-02' });

    await buyerApi.cancelSubscription('sub-1');
    expect(mockedClient.post).toHaveBeenCalledWith('/buyer/subscriptions/sub-1/cancel');
  });

  it('keeps checkout, orders, subscriptions, and notifications strictly inside MILK_BUYER guard', () => {
    const buyer = {
      token: 'tok-b',
      actorType: 'CUSTOMER',
      role: 'MILK_BUYER',
      status: 'ACTIVE',
      permissions: [...BUYER_PERMISSION_KEYS],
    };
    expect(evaluateRouteAccess(buyer, '/(buyer)/checkout').allowed).toBe(true);
    expect(evaluateRouteAccess(buyer, '/(buyer)/orders').allowed).toBe(true);
    expect(evaluateRouteAccess(buyer, '/(buyer)/subscriptions').allowed).toBe(true);
    expect(evaluateRouteAccess(buyer, '/(buyer)/notifications').allowed).toBe(true);

    const staff = {
      token: 'tok-s',
      actorType: 'STAFF',
      role: 'DAIRY_ADMIN',
      status: 'ACTIVE',
      permissions: ['dairy_orders:manage'],
    };
    expect(evaluateRouteAccess(staff, '/(buyer)/checkout').allowed).toBe(false);
    expect(evaluateRouteAccess(staff, '/(buyer)/orders').allowed).toBe(false);
  });
});
