import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Address } from 'viem'
import { Icon, card, shortAddress } from './RelayUi'
import { apiBaseUrl } from './tokens'
import type { TransferNetwork } from './transfer'

type Asset = { id: string; symbol: string; usdValue: number | null }
type Portfolio = {
  address: string
  chainId: number
  assets: Asset[]
  updatedAt: number
  stale: boolean
}

export const portfolioKey = (chainId?: number, wallet?: string) => ['wallet-portfolio', chainId, wallet?.toLowerCase()] as const
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
const money = (usd: number) => usd > 0 && usd < 0.01 ? '<$0.01' : currency.format(usd)
const shareLabel = (share: number) => share > 0 && share < 0.001 ? '<0.1%' : percent.format(share)
const colors = ['#b7a1ff', '#6fe0c1', '#76b8ff', '#ffbd84', '#ef92b6', '#e1d477']
const minimumTokenUsd = 0.10

function Allocation({ data }: { data: Portfolio }) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [showHidden, setShowHidden] = useState(false)
  const hidden = data.assets.filter(asset => asset.id !== 'native' && (asset.usdValue ?? 0) < minimumTokenUsd)
  const hiddenIds = new Set(hidden.map(asset => asset.id))
  const visible = data.assets.filter(asset => !hiddenIds.has(asset.id))
  const priced = visible.filter((asset): asset is Asset & { usdValue: number } => asset.usdValue !== null)
  const unpricedNative = visible.find(asset => asset.id === 'native' && asset.usdValue === null)
  const total = priced.reduce((sum, asset) => sum + asset.usdValue, 0)
  const hasIncompleteTotal = hidden.length > 0 || Boolean(unpricedNative)
  let offset = 0
  const slices = priced.map((asset, index) => {
    const share = asset.usdValue / total
    const start = offset
    offset += share
    return { ...asset, share, start, color: colors[index] ?? `hsl(${(index * 137.5) % 360} 65% 72%)` }
  })
  const active = slices.find(asset => asset.id === activeId)
  const centerValue = active?.usdValue ?? (priced.length || data.assets.length === 0 ? total : null)
  const symbols = new Set<string>()
  const duplicates = new Set<string>()
  for (const asset of data.assets) {
    if (symbols.has(asset.symbol)) duplicates.add(asset.symbol)
    symbols.add(asset.symbol)
  }

  return (
    <>
      <div className="relative mx-auto my-5 grid size-48 place-items-center">
        <svg viewBox="0 0 120 120" aria-label="Allocation by USD value" role="img" className="absolute inset-0 size-full">
          <circle cx="60" cy="60" r="50" fill="none" stroke="#332d45" strokeWidth="10"/>
          {slices.map(asset => (
            <circle key={asset.id} data-asset={asset.id} cx="60" cy="60" r="50" fill="none"
              pathLength="100" transform="rotate(-90 60 60)"
              stroke={asset.color} strokeWidth={active?.id === asset.id ? 13 : 10}
              strokeDasharray={asset.share === 1 ? undefined : `${asset.share * 100} ${(1 - asset.share) * 100}`}
              strokeDashoffset={-asset.start * 100} opacity={!active || active.id === asset.id ? 1 : 0.35}
              className="cursor-pointer transition-[stroke-width,opacity] duration-150"
              onPointerEnter={e => { if (e.pointerType !== 'touch') setActiveId(asset.id) }}
              onPointerLeave={e => { if (e.pointerType !== 'touch') setActiveId(null) }}
              onClick={() => setActiveId(asset.id)}
            />
          ))}
        </svg>
        <div className="pointer-events-none relative grid max-w-[8.2rem] gap-0.5 text-center" title={centerValue === null ? undefined : money(centerValue)}>
          <span className="truncate text-xs font-medium text-muted">{active?.symbol ?? (hasIncompleteTotal ? 'Shown value' : 'Total value')}</span>
          <strong className="font-display text-2xl font-bold tracking-tight tabular-nums">
            {centerValue === null ? '—' : centerValue >= 1_000_000 ? compact.format(centerValue) : money(centerValue)}
          </strong>
          <span className="text-xs text-muted">{active ? shareLabel(active.share) : 'USD'}</span>
        </div>
      </div>
      {data.assets.length === 0 && <p className="text-center text-sm text-muted">No assets on this network.</p>}
      {visible.length === 0 && hidden.length > 0 && <p className="text-center text-sm text-muted">No assets meet the display filter.</p>}
      {(slices.length > 0 || unpricedNative) && (
        <ul aria-label="Assets by value" className="max-h-60 divide-y divide-edge overflow-auto border-t border-edge">
          {slices.map(asset => (
            <li key={asset.id}>
              <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-md px-1.5 text-left text-sm hover:bg-white/5 focus-visible:-outline-offset-2"
                title={asset.id === 'native' ? 'Native ETH' : asset.id}
                onFocus={() => setActiveId(asset.id)} onBlur={() => setActiveId(null)}
                onPointerEnter={e => { if (e.pointerType !== 'touch') setActiveId(asset.id) }}
                onPointerLeave={e => { if (e.pointerType !== 'touch') setActiveId(null) }}
                onClick={() => setActiveId(asset.id)} onKeyDown={e => { if (e.key === 'Escape') setActiveId(null) }}>
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: asset.color }}/>
                <span className="min-w-0 flex-1 truncate font-semibold">{asset.symbol}
                  {duplicates.has(asset.symbol) && <small className="ml-1 text-muted">{asset.id === 'native' ? 'Native' : shortAddress(asset.id)}</small>}
                </span>
                <span className="text-xs tabular-nums text-muted">{shareLabel(asset.share)}</span>
                <span className="min-w-20 text-right font-medium tabular-nums">{money(asset.usdValue)}</span>
              </button>
            </li>
          ))}
          {unpricedNative && (
            <li className="flex min-h-11 items-center justify-between gap-2 px-1.5 text-sm">
              <span className="font-semibold">{unpricedNative.symbol}</span>
              <span className="text-xs text-muted">No USD estimate</span>
            </li>
          )}
        </ul>
      )}
      {hidden.length > 0 && (
        <details className="mt-3 text-xs text-muted" onToggle={event => setShowHidden(event.currentTarget.open)}>
          <summary className="w-fit cursor-pointer py-1 hover:text-accent">Hidden tokens ({hidden.length})</summary>
          {showHidden && (
            <>
              <p className="mt-2">Tokens under {money(minimumTokenUsd)} or without a USD estimate.</p>
              <ul className="mt-2 max-h-40 divide-y divide-edge overflow-auto">
                {hidden.map(asset => (
                  <li key={asset.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0 truncate" title={asset.id}>{asset.symbol} <small>{shortAddress(asset.id)}</small></span>
                    <span className="shrink-0 tabular-nums">{asset.usdValue === null ? 'No USD estimate' : money(asset.usdValue)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
    </>
  )
}

export function WalletPortfolio({ wallet, network }: { wallet?: Address; network?: TransferNetwork }) {
  const query = useQuery({
    queryKey: portfolioKey(network?.id, wallet),
    enabled: Boolean(wallet && network),
    staleTime: 60_000, refetchInterval: 60_000, retry: false, networkMode: 'always',
    queryFn: async ({ signal, client, queryKey }): Promise<Portfolio> => {
      const params = new URLSearchParams({ chainId: String(network!.id), address: wallet! })
      const cached = client.getQueryState<Portfolio>(queryKey)
      if (cached?.isInvalidated || cached?.data?.stale) params.set('refresh', '1')
      const response = await fetch(`${apiBaseUrl?.replace(/\/$/, '') || '/api'}/portfolio?${params}`, { signal })
      if (!response.ok) throw new Error('Portfolio unavailable')
      const data = await response.json() as Portfolio
      if (data.address !== wallet!.toLowerCase() || data.chainId !== network!.id || !Array.isArray(data.assets)) {
        throw new Error('Unexpected portfolio response')
      }
      return data
    },
  })
  const { data } = query
  const refreshFailed = query.isError || data?.stale
  const status = !wallet ? 'Connect your wallet to view its assets.'
    : !network ? 'Choose Ethereum or Base to view assets.'
    : !data && query.isPending ? 'Loading wallet assets…' : null
  return (
    <section className={`${card} overflow-hidden bg-[radial-gradient(ellipse_at_100%_0%,#2e204c,transparent_70%)] p-5 sm:p-6`} aria-labelledby="balance-title">
      <header className="flex items-center justify-between gap-2">
        <h2 id="balance-title" className="flex items-center gap-2.5 text-sm font-bold text-[#c4bdd7]"><Icon name="wallet" size={17} className="text-accent"/>Wallet assets</h2>
        {network && <span className="flex items-center gap-2 rounded-full border border-[#433751] px-2.5 py-1 text-xs font-semibold"><span className="size-1.5 rounded-full bg-accent"/>{network.name}</span>}
      </header>
      {status && <p role="status" className="mt-5 text-sm text-muted">{status}</p>}
      {wallet && network && data && <Allocation data={data}/>}
      {wallet && network && refreshFailed && (
        <div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3 text-xs text-muted">
          <span>{data ? `Refresh failed · Last updated ${new Date(data.updatedAt).toLocaleString()}` : 'Wallet assets are unavailable.'}</span>
          <button type="button" disabled={query.isFetching} className="min-h-9 px-2 font-bold text-accent hover:underline"
            onClick={() => void query.refetch()}>{query.isFetching ? 'Retrying…' : 'Retry'}</button>
        </div>
      )}
    </section>
  )
}
