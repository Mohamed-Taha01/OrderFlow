import type { ShipmentView } from '@orderflow/shared';

/** A shipment as the API answers it, for the courier record, shipping, and order tests. */
export const testShipment = (extra: Partial<ShipmentView> = {}): ShipmentView => ({
  id: 's1',
  status: 'HandedOver',
  courier: 'بوسطة',
  trackingNumber: null,
  handedOverBy: { email: 'ali@example.com' },
  handedOverAt: '2026-12-20T10:00:00.000Z',
  statusUpdatedBy: null,
  statusUpdatedAt: null,
  customerAgreement: null,
  cancellationRequested: false,
  recipient: {
    recipientName: 'منى أحمد',
    phone: '+201012345678',
    governorate: 'Cairo',
    area: 'مدينة نصر',
    street: '12 شارع مكرم عبيد',
    landmark: 'بجوار الصيدلية',
  },
  lines: [{ orderItemId: 'l1', productName: 'قميص كتان', sku: 'SHIRT-M-BLK', size: 'M', color: 'أسود', quantity: 2 }],
  ...extra,
});
