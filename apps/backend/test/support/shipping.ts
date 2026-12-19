import type { ShipmentActionResult } from '@orderflow/shared';
import type TestAgent from 'supertest/lib/agent';
import { detailOf, insertOrder } from './admin-orders';
import type { TestApp } from './app';
import { createProduct } from './storefront';

/**
 * Week-10 helpers (specs/010-shipping-tracking): an order taken through the
 * real API to `InFulfillment` with chosen lines packed, and a handover.
 * The agent must hold every box it uses (the owner does).
 */

export async function shippingVariant(t: TestApp, storeId: string, physical = 10): Promise<string> {
  const product = await createProduct(t.db, storeId, {
    basePrice: '300.00',
    variants: [{ size: 'M', color: 'أسود', physical }],
  });
  return product.variantIds[0];
}

/**
 * Confirmed, started, every line picked in full, and the lines at
 * `packIndexes` (all by default) reviewed and packed.
 */
export async function packedOrder(
  t: TestApp,
  agent: TestAgent,
  storeId: string,
  lines: { variantId: string; quantity: number }[],
  packIndexes: number[] = lines.map((_, index) => index),
): Promise<{ id: string; orderNumber: string; lineIds: string[] }> {
  const { id, orderNumber } = await insertOrder(t.db, storeId, { lines });
  const { updatedAt } = await detailOf(agent, id);
  const confirmed = await agent
    .post(`/api/admin/orders/${id}/contact-attempts`)
    .send({ expectedUpdatedAt: updatedAt, result: 'Confirmed' });
  if (confirmed.body.outcome !== 'ready') throw new Error(`Not ready: ${JSON.stringify(confirmed.body)}`);
  const base = `/api/admin/fulfillment/orders/${id}`;
  await agent.post(`${base}/start`).send({}).expect(200);
  const detail = await detailOf(agent, id);
  const lineIds = detail.lines.map((line) => line.id);
  for (const [index, lineId] of lineIds.entries()) {
    await agent.post(`${base}/lines/${lineId}/pick`).send({ pickedQuantity: lines[index].quantity }).expect(200);
  }
  for (const index of packIndexes) {
    await agent.post(`${base}/lines/${lineIds[index]}/review`).send({}).expect(200);
    await agent.post(`${base}/lines/${lineIds[index]}/pack`).send({}).expect(200);
  }
  return { id, orderNumber, lineIds };
}

export const handOverRequest = (agent: TestAgent, orderId: string, body: Record<string, unknown>) =>
  agent.post(`/api/admin/shipments/orders/${orderId}`).send(body);

/** Hands over `lineIds` (with their quantities); fails the test on any refusal. */
export async function handOver(
  agent: TestAgent,
  orderId: string,
  lines: { orderItemId: string; quantity: number }[],
  extra: { courier?: string; trackingNumber?: string; customerAgreementNote?: string } = {},
): Promise<ShipmentActionResult> {
  const response = await handOverRequest(agent, orderId, { courier: 'بوسطة', lines, ...extra });
  if (response.status !== 200) throw new Error(`Handover failed: ${response.status} ${JSON.stringify(response.body)}`);
  return response.body as ShipmentActionResult;
}

export const shipmentStatusRequest = (agent: TestAgent, shipmentId: string, status: string) =>
  agent.post(`/api/admin/shipments/${shipmentId}/status`).send({ status });
