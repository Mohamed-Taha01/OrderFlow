import { z } from 'zod';

/** `GET /api/admin/variants/:id/stock` query: the history page. Used only by the API. */
export const stockQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type StockQuery = z.output<typeof stockQuerySchema>;

/** Movements per history page (contracts/http-api.md § Stock). */
export const MOVEMENTS_PAGE_SIZE = 20;
