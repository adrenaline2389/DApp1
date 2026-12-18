const express = require('express');
const rateLimit = require('express-rate-limit');

const router = express.Router();
const networks = new Map([['1', 'eth-mainnet'], ['8453', 'base-mainnet']]);
const addressPattern = /^0x[0-9a-f]{40}$/i;
const cache = new Map();
const inFlight = new Map();
const freshnessMs = 60_000;
const cacheCapacity = 256;

function readHolding(token) {
  const native = token.tokenAddress === null;
  if (!native && !addressPattern.test(token.tokenAddress)) throw new Error('Invalid contract address');
  if (typeof token.tokenBalance !== 'string' || !/^(0x[0-9a-f]+|\d+)$/i.test(token.tokenBalance)) {
    throw new Error('Invalid balance');
  }
  const raw = BigInt(token.tokenBalance);
  if (raw === 0n) return null;

  const id = native ? 'native' : token.tokenAddress.toLowerCase();
  const metadata = token.tokenMetadata;
  const decimals = native ? 18 : metadata?.decimals;
  const symbol = metadata?.symbol?.trim() || (native ? 'ETH' : id.slice(0, 6) + '…' + id.slice(-4));
  const price = token.tokenPrices?.find(p => p.currency?.toLowerCase() === 'usd');
  let usdValue = null;
  if (Number.isInteger(decimals) && decimals >= 0 && decimals <= 255 && Number(price?.value) > 0) {
    const value = Number(raw.toString() + 'e-' + decimals) * Number(price.value);
    if (Number.isFinite(value) && value > 0) usdValue = value;
  }
  return { id, symbol, usdValue };
}

async function loadPortfolio(address, chainId, apiKey) {
  const network = networks.get(chainId);
  const holdings = new Map();
  const cursors = new Set();
  const signal = AbortSignal.timeout(30_000);
  let pageKey;
  do {
    const response = await fetch('https://api.g.alchemy.com/data/v1/' + encodeURIComponent(apiKey) + '/assets/tokens/by-address', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        addresses: [{ address, networks: [network] }],
        withMetadata: true, withPrices: true, includeNativeTokens: true, includeErc20Tokens: true,
        pageKey,
      }),
    });
    if (!response.ok) throw new Error('Alchemy HTTP ' + response.status);
    const result = await response.json();
    if (result.error || !Array.isArray(result.data?.tokens)) throw new Error('Incomplete portfolio');
    for (const token of result.data.tokens) {
      if (token.network !== network || token.address?.toLowerCase() !== address) {
        throw new Error('Unexpected portfolio scope');
      }
      const holding = readHolding(token);
      if (holding) holdings.set(holding.id, holding);
    }
    pageKey = result.data.pageKey;
    if (pageKey) {
      if (typeof pageKey !== 'string' || cursors.has(pageKey)) throw new Error('Invalid portfolio cursor');
      cursors.add(pageKey);
    }
  } while (pageKey);

  const assets = [...holdings.values()].sort((a, b) => (b.usdValue ?? 0) - (a.usdValue ?? 0));
  const priced = assets.filter(asset => asset.usdValue !== null);
  const totalUsd = assets.length && !priced.length ? null : priced.reduce((sum, asset) => sum + asset.usdValue, 0);
  if (totalUsd !== null && !Number.isFinite(totalUsd)) throw new Error('Invalid portfolio total');
  return { address, chainId: Number(chainId), assets, totalUsd, updatedAt: Date.now(), stale: false };
}

router.get('/', rateLimit({
  windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many portfolio requests. Try again in a minute.' },
}), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { address, chainId } = req.query;
  if (typeof address !== 'string' || !addressPattern.test(address) || !networks.has(chainId)) {
    return res.status(400).json({ error: 'Provide a wallet address and a supported chain ID (1 or 8453).' });
  }
  const wallet = address.toLowerCase();
  const key = chainId + ':' + wallet;
  const saved = cache.get(key);
  if (saved && req.query.refresh !== '1' && Date.now() - saved.updatedAt < freshnessMs) return res.json(saved);

  const apiKey = process.env.ALCHEMY_API_KEY?.trim();
  if (!apiKey) return res.status(503).json({ error: 'The portfolio service is not configured.' });

  try {
    let request = inFlight.get(key);
    if (!request) {
      request = loadPortfolio(wallet, chainId, apiKey).then(portfolio => {
        cache.delete(key);
        cache.set(key, portfolio);
        if (cache.size > cacheCapacity) cache.delete(cache.keys().next().value);
        return portfolio;
      }).finally(() => inFlight.delete(key));
      inFlight.set(key, request);
    }
    return res.json(await request);
  } catch (error) {
    console.warn('Portfolio lookup failed:', error.message.startsWith('Alchemy HTTP ') ? error.message : error.name);
    if (saved) return res.json({ ...saved, stale: true });
    return res.status(502).json({ error: 'Unable to load wallet assets right now.' });
  }
});

module.exports = router;
