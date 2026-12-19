import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { testShipment } from '@/test/shipment';
import { CourierRecord, type CourierRecordText } from './courier-record';

const text: CourierRecordText = {
  recipient: 'المستلم',
  phone: 'الموبايل',
  governorate: 'المحافظة',
  area: 'المنطقة',
  street: 'الشارع',
  landmark: 'علامة مميزة',
  trackingNumber: 'رقم التتبع',
  handedOver: 'سلّمها',
  statusUpdated: 'حدّث الحالة',
  agreement: 'موافقة العميل',
  cancellationRequested: 'مطلوب إلغاؤها',
  lines: 'البنود',
  none: '—',
};

describe('CourierRecord', () => {
  it('shows every field the courier needs, the phone left to right, and only the shipped lines', () => {
    render(<CourierRecord shipment={testShipment()} status="مع شركة الشحن" text={text} locale="ar" />);
    expect(screen.getByRole('heading', { name: 'بوسطة' })).toBeInTheDocument();
    expect(screen.getByText('مع شركة الشحن')).toBeInTheDocument();
    expect(screen.getByText('منى أحمد')).toBeInTheDocument();
    expect(screen.getByText('+201012345678')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText('القاهرة')).toBeInTheDocument();
    expect(screen.getByText('مدينة نصر')).toBeInTheDocument();
    expect(screen.getByText('12 شارع مكرم عبيد')).toBeInTheDocument();
    expect(screen.getByText('بجوار الصيدلية')).toBeInTheDocument();
    expect(screen.getByText('قميص كتان')).toBeInTheDocument();
    expect(screen.getByText('SHIRT-M-BLK')).toBeInTheDocument();
    expect(screen.queryByText(text.trackingNumber, { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByText(text.cancellationRequested)).not.toBeInTheDocument();
  });

  it('omits a missing landmark, and shows the tracking number, the agreement, and the cancellation mark', () => {
    render(
      <CourierRecord
        shipment={testShipment({
          trackingNumber: 'BST-99812',
          cancellationRequested: true,
          customerAgreement: { by: { email: 'ali@example.com' }, at: '2026-12-20T10:00:00.000Z', note: 'وافقت على الباقي' },
          recipient: { ...testShipment().recipient, landmark: null },
        })}
        status="مع شركة الشحن"
        text={text}
        locale="ar"
      />,
    );
    expect(screen.queryByText(text.landmark)).not.toBeInTheDocument();
    expect(screen.getByText('BST-99812')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText(text.cancellationRequested)).toBeInTheDocument();
    expect(screen.getByText(/وافقت على الباقي/)).toBeInTheDocument();
  });
});
