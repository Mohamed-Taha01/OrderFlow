import type { AddressInfo } from 'node:net';
import { request as httpRequest, type Server } from 'node:http';
import type { ProductDetail, ProductImageSummary } from '@orderflow/shared';
import request from 'supertest';
import { PASSWORD, ownerWithStore } from './support/accounts';
import { bootApp, type TestApp } from './support/app';
import { TEST_PHOTOS_URL } from './support/storage';

/**
 * Product photos through the admin API (specs/003-product-catalog US4,
 * contracts/http-api.md § Photos), with the photos disk in memory.
 */
describe('Product photos (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await bootApp();
  });

  afterAll(async () => {
    await t.close();
  });

  /** A 1×1 PNG. */
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );

  type Owner = Awaited<ReturnType<typeof ownerWithStore>>;

  let counter = 0;
  async function product(owner: Owner): Promise<ProductDetail> {
    counter += 1;
    const prefix = `IMG${Date.now().toString(36).toUpperCase()}${counter}`;
    const body = {
      name: 'Tee',
      basePrice: '250',
      variants: [
        { sku: `${prefix}-B`, size: 'M', color: 'Black' },
        { sku: `${prefix}-W`, size: 'M', color: 'White' },
      ],
    };
    return (await owner.agent.post('/api/admin/products').send(body).expect(201)).body as ProductDetail;
  }

  function upload(owner: Owner, productId: string, file: Buffer, name: string, color?: string) {
    const call = owner.agent.post(`/api/admin/products/${productId}/images`).attach('file', file, name);
    return color === undefined ? call : call.field('color', color);
  }

  async function rows(productId: string) {
    const { rows } = await t.db.query<{ id: string; color: string | null; storage_key: string; sort_order: number }>(
      `SELECT id, color, storage_key, sort_order FROM product_images WHERE product_id = $1 ORDER BY sort_order, id`,
      [productId],
    );
    return rows;
  }

  const filesOf = (storeId: string) => t.photos.keys().filter((key) => key.startsWith(`stores/${storeId}/`))

  it('stores a PNG tagged black under the store, with a public url', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    const response = await upload(owner, tee.id, png, 'photo.png', 'black').expect(201);
    const image = response.body as ProductImageSummary;
    expect(image).toMatchObject({ color: 'Black', sortOrder: 0 });
    expect(image.url.startsWith(`${TEST_PHOTOS_URL}/stores/${owner.storeId}/photos/`)).toBe(true);
    const [row] = await rows(tee.id);
    expect(row.storage_key).toMatch(new RegExp(`^stores/${owner.storeId}/photos/[0-9a-f-]{36}\\.png$`));
    expect(t.photos.keys()).toContain(row.storage_key);
  });

  it('answers 415 image_type_invalid for text named .jpg, and stores nothing', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    const response = await upload(owner, tee.id, Buffer.from('not an image at all'), 'photo.jpg').expect(415);
    expect(response.body).toMatchObject({ code: 'image_type_invalid' });
    expect(filesOf(owner.storeId)).toEqual([]);
  });

  it('answers 413 image_too_large over 5 MB, and stores nothing', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    const big = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]);
    const response = await upload(owner, tee.id, big, 'big.png').expect(413);
    expect(response.body).toMatchObject({ code: 'image_too_large' });
    expect(filesOf(owner.storeId)).toEqual([]);
  });

  it('answers 400 color_unknown and deletes the stored file', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    const response = await upload(owner, tee.id, png, 'photo.png', 'Purple').expect(400);
    expect(response.body).toMatchObject({ fields: { color: 'color_unknown' } });
    expect(filesOf(owner.storeId)).toEqual([]);
    expect(await rows(tee.id)).toEqual([]);
  });

  it('answers 409 too_many_images for a 21st photo', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    for (let index = 0; index < 20; index += 1) {
      await upload(owner, tee.id, png, 'photo.png').expect(201);
    }
    const response = await upload(owner, tee.id, png, 'photo.png').expect(409);
    expect(response.body).toMatchObject({ code: 'too_many_images' });
    expect(filesOf(owner.storeId)).toHaveLength(20);
  });

  it('reorders, recolors, and removes photos; colors without one are flagged and the product stays published', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    const first = (await upload(owner, tee.id, png, 'a.png', 'Black').expect(201)).body as ProductImageSummary;
    const second = (await upload(owner, tee.id, png, 'b.png', 'Black').expect(201)).body as ProductImageSummary;
    const general = (await upload(owner, tee.id, png, 'c.png').expect(201)).body as ProductImageSummary;

    let detail = (await owner.agent.get(`/api/admin/products/${tee.id}`).expect(200)).body as ProductDetail;
    expect(detail.status).toBe('Published');
    expect(detail.colors).toEqual([
      { color: 'Black', hasImage: true },
      { color: 'White', hasImage: false },
    ]);

    await owner.agent
      .put(`/api/admin/products/${tee.id}/images/order`)
      .send({ ids: [second.id, first.id, general.id] })
      .expect(204);
    await owner.agent
      .put(`/api/admin/products/${tee.id}/images/order`)
      .send({ ids: [second.id, first.id] })
      .expect(400);

    const recolored = await owner.agent.patch(`/api/admin/images/${general.id}`).send({ color: 'WHITE' }).expect(200);
    expect(recolored.body).toMatchObject({ id: general.id, color: 'White' });

    const generalKey = (await rows(tee.id)).find((row) => row.id === general.id)!.storage_key;
    await owner.agent.delete(`/api/admin/images/${general.id}`).expect(204);
    expect(t.photos.keys()).not.toContain(generalKey);

    detail = (await owner.agent.get(`/api/admin/products/${tee.id}`).expect(200)).body as ProductDetail;
    expect(detail.images.map((image) => image.id)).toEqual([second.id, first.id]);
    expect(detail.colors).toEqual([
      { color: 'Black', hasImage: true },
      { color: 'White', hasImage: false },
    ]);
  });

  it('answers 404 to a member of another store on every photo route', async () => {
    const owner = await ownerWithStore(t);
    const stranger = await ownerWithStore(t);
    const tee = await product(owner);
    const image = (await upload(owner, tee.id, png, 'a.png').expect(201)).body as ProductImageSummary;

    await upload(stranger, tee.id, png, 'x.png').expect(404);
    await stranger.agent.patch(`/api/admin/images/${image.id}`).send({ color: null }).expect(404);
    await stranger.agent.put(`/api/admin/products/${tee.id}/images/order`).send({ ids: [image.id] }).expect(404);
    await stranger.agent.delete(`/api/admin/images/${image.id}`).expect(404);
    expect(filesOf(stranger.storeId)).toEqual([]);
    expect(await rows(tee.id)).toHaveLength(1);
  });

  it('leaves no row and no file when the upload is aborted mid-stream', async () => {
    const owner = await ownerWithStore(t);
    const tee = await product(owner);
    const signIn = await request(t.app.getHttpServer())
      .post('/api/auth/sign-in')
      .set('X-Forwarded-For', '10.250.0.1')
      .send({ email: owner.email, password: PASSWORD })
      .expect(200);
    const cookie = (signIn.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');

    const server = t.app.getHttpServer() as unknown as Server;
    if (!server.listening) await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    const boundary = 'orderflow-abort';
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
    );
    await new Promise<void>((resolve) => {
      const req = httpRequest({
        host: '127.0.0.1',
        port,
        method: 'POST',
        path: `/api/admin/products/${tee.id}/images`,
        headers: {
          cookie,
          'content-type': `multipart/form-data; boundary=${boundary}`,
          'content-length': String(head.length + png.length + 2 * 1024 * 1024),
        },
      });
      req.on('error', () => resolve());
      req.on('close', () => resolve());
      req.write(head);
      req.write(png);
      req.write(Buffer.alloc(64 * 1024));
      setTimeout(() => req.destroy(), 200);
    });
    // Give the server a moment to notice the closed socket and clean up.
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(await rows(tee.id)).toEqual([]);
    expect(filesOf(owner.storeId)).toEqual([]);
  });
});
