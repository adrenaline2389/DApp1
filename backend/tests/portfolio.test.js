const express = require('express');
const request = require('supertest');

const wallet = '0x' + 'a'.repeat(40);
const usdc = '0x' + 'b'.repeat(40);
const other = '0x' + 'c'.repeat(40);
const originalFetch = global.fetch;
const originalKey = process.env.ALCHEMY_API_KEY;
let app;

function holding(tokenAddress, symbol, tokenBalance, decimals, price, network = 'eth-mainnet') {
  return { network, address: wallet, tokenAddress, tokenBalance, tokenMetadata: { decimals, symbol },
    tokenPrices: price === null ? [] : [{ currency: 'usd', value: price }] };
}
const eth = holding(null, 'ETH', '0x6f05b59d3b20000', 18, '1500');
const coin = holding(usdc, 'USDC', '250000000', 6, '1');
const page = (tokens, pageKey) => ({ ok: true, json: async () => ({ data: { tokens, pageKey } }) });
const read = (chainId = '1', address = wallet, extra = {}) => request(app).get('/api/portfolio').query({ address, chainId, ...extra });

beforeEach(() => {
  jest.resetModules();
  global.fetch = jest.fn();
  process.env.ALCHEMY_API_KEY = 'test-only';
  app = express().use('/api/portfolio', require('../routes/portfolio'));
});

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.ALCHEMY_API_KEY;
  else process.env.ALCHEMY_API_KEY = originalKey;
});

test('all pages, raw decimal and hex balances, and deduplication by contract', async () => {
  fetch.mockResolvedValueOnce(page([eth, coin], 'next')).mockResolvedValueOnce(page([coin, holding(other, 'USDC', '1', 0, null)]));
  const { body } = await read().expect(200);
  expect(body).toMatchObject({ totalUsd: 1000, stale: false, assets: [
    { id: 'native', usdValue: 750 }, { id: usdc, usdValue: 250 }, { id: other, usdValue: null },
  ] });
  const calls = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
  expect(calls[0]).toMatchObject({ addresses: [{ address: wallet, networks: ['eth-mainnet'] }], includeNativeTokens: true, includeErc20Tokens: true, withPrices: true });
  expect(calls[1].pageKey).toBe('next');
});

test('cache is shared for simultaneous reads, scoped to wallet and chain, and expires after 60 seconds', async () => {
  const clock = jest.spyOn(Date, 'now');
  const now = Date.now();
  clock.mockReturnValue(now);
  let release;
  fetch.mockReturnValueOnce(new Promise(resolve => { release = resolve; })).mockResolvedValue(page([]));
  const first = read().then(r => r.body);
  const second = read('1', wallet.toUpperCase().replace('0X', '0x')).then(r => r.body);
  await new Promise(resolve => setTimeout(resolve, 25));
  release(page([eth]));
  expect(await Promise.all([first, second])).toEqual([expect.objectContaining({ totalUsd: 750 }), expect.objectContaining({ totalUsd: 750 })]);
  expect(fetch).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(now + 59_999);
  await read().expect(200);
  await read('8453').expect(200);
  await read('1', other).expect(200);
  expect(fetch).toHaveBeenCalledTimes(3);
  clock.mockReturnValue(now + 60_000);
  expect((await read()).body.totalUsd).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(4);
});

test('a failed refresh keeps the original snapshot and timestamp; another chain has no fallback', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  fetch.mockResolvedValueOnce(page([eth, coin])).mockResolvedValue({ ok: false, status: 429 });
  const saved = (await read()).body;
  expect((await read('1', wallet, { refresh: '1' })).body).toEqual({ ...saved, stale: true });
  await read('8453').expect(502);
});

test('missing quotes or token precision are unknown; a complete empty wallet is zero', async () => {
  fetch.mockResolvedValueOnce(page([holding(usdc, 'USDC', '2', null, '1'), holding(other, 'T', '4', 18, null)]));
  const result = (await read()).body;
  expect(result.totalUsd).toBeNull();
  expect(result.assets.map(asset => asset.usdValue)).toEqual([null, null]);
  fetch.mockResolvedValueOnce(page([holding(usdc, 'USDC', '0x0', 6, '1')]));
  expect((await read('1', wallet, { refresh: '1' })).body).toMatchObject({ totalUsd: 0, assets: [] });
});

test('a network partial error, invalid cursor loop or incomplete balance cannot become an empty wallet', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ data: { tokens: [] }, error: { partialErrors: [{ network: 'eth-mainnet' }] } }) });
  await read().expect(502);
  fetch.mockResolvedValueOnce(page([eth], 'repeat')).mockResolvedValueOnce(page([], 'repeat'));
  await read().expect(502);
  fetch.mockResolvedValueOnce(page([{ ...eth, tokenBalance: null }]));
  await read().expect(502);
  fetch.mockResolvedValueOnce(page([{ ...eth, network: 'base-mainnet' }]));
  await read().expect(502);
});

test('invalid inputs and unconfigured upstream have distinct errors', async () => {
  delete process.env.ALCHEMY_API_KEY;
  await read('1', 'bad').expect(400);
  await read('10').expect(400);
  await read('8453').expect(503);
  expect(fetch).not.toHaveBeenCalled();
});
