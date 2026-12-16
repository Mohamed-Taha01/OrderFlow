import { webOrigins } from './web-origins';

describe('webOrigins', () => {
  it('trusts both local names for the same dev server', () => {
    expect(webOrigins('http://localhost:5173', 'development')).toEqual([
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]);
    expect(webOrigins('http://127.0.0.1:5173/', 'test')).toEqual([
      'http://127.0.0.1:5173',
      'http://localhost:5173',
    ]);
  });

  it('trusts only WEB_ORIGIN in production', () => {
    expect(webOrigins('http://localhost:5173', 'production')).toEqual(['http://localhost:5173']);
    expect(webOrigins('https://app.orderflow.com', 'development')).toEqual(['https://app.orderflow.com']);
  });
});
