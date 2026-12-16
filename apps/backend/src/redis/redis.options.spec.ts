import { redisOptionsFromUrl } from './redis.options';

describe('redisOptionsFromUrl', () => {
  it('reads host, port, password, and database from the URL', () => {
    expect(
      redisOptionsFromUrl('redis://:secret@redis.internal:6380/2'),
    ).toEqual({
      host: 'redis.internal',
      port: 6380,
      username: undefined,
      password: 'secret',
      db: 2,
      maxRetriesPerRequest: null,
    });
  });

  it('uses Redis defaults when the URL is bare', () => {
    expect(redisOptionsFromUrl('redis://localhost')).toMatchObject({
      host: 'localhost',
      port: 6379,
      db: 0,
    });
  });
});
