import { queryOptions, useQuery } from '@tanstack/react-query'
import { erc20Abi, isAddress, type Address } from 'viem'
import { usePublicClient } from 'wagmi'

export interface Token {
  name: string
  symbol: string
  address: Address
  decimals: number
  isNative: boolean
  iconUrl?: string | null
}

interface CatalogToken {
  name: string
  symbol: string
  contract_address: Address
  decimals: number
  is_native: boolean
  is_active: boolean
  display_order: number
  icon_url?: string | null
}

const tokenIcon = (id: number) => `https://s2.coinmarketcap.com/static/img/coins/64x64/${id}.png`
export const nativeEth: Token = {
  name: 'Ethereum',
  symbol: 'ETH',
  address: '0x0000000000000000000000000000000000000000',
  decimals: 18,
  isNative: true,
  iconUrl: tokenIcon(1027),
}

const defaults: Record<number, Token[]> = {
  1: [
    nativeEth,
    { name: 'Tether USD', symbol: 'USDT', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, isNative: false, iconUrl: tokenIcon(825) },
    { name: 'USD Coin', symbol: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, isNative: false, iconUrl: tokenIcon(3408) },
  ],
  8453: [
    nativeEth,
    { name: 'USD Coin', symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, isNative: false, iconUrl: tokenIcon(3408) },
  ],
}

export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL
  || (import.meta.env.DEV ? 'http://localhost:3001/api' : '')

export function useTokens(chainId: number) {
  const fallback = defaults[chainId]
  const catalog = useQuery({
    queryKey: ['transfer-token-catalog', chainId],
    enabled: Boolean(apiBaseUrl && fallback),
    retry: false,
    staleTime: 60_000,
    queryFn: async ({ signal }): Promise<Token[]> => {
      const response = await fetch(`${apiBaseUrl}/tokens?chain_id=${chainId}`, { signal })
      if (!response.ok) throw new Error(`Token catalog returned HTTP ${response.status}`)
      const result = await response.json()
      if (!result.success || !Array.isArray(result.data?.tokens)) throw new Error('Invalid token catalog')

      return (result.data.tokens as CatalogToken[])
        .filter(token => token.is_active && isAddress(token.contract_address, { strict: false }))
        .filter(token => Number.isInteger(token.decimals) && token.decimals >= 0 && token.decimals <= 255)
        .sort((a, b) => a.display_order - b.display_order)
        .map(token => ({
          name: token.name,
          symbol: token.symbol,
          address: token.contract_address,
          decimals: token.decimals,
          isNative: token.is_native,
          iconUrl: token.icon_url,
        }))
    },
  })

  return { tokens: catalog.data ?? fallback ?? [], catalog }
}

function tokenBalanceOptions(client: ReturnType<typeof usePublicClient>, chainId?: number, wallet?: Address, token?: Token) {
  return queryOptions({
    queryKey: ['relay-token-balance', chainId, wallet, token?.address],
    enabled: !!chainId && !!client && !!wallet && !!token && !token.isNative,
    queryFn: async () => {
      const contract = { address: token!.address, abi: erc20Abi } as const
      const [value, decimals] = await Promise.all([
        client!.readContract({ ...contract, functionName: 'balanceOf', args: [wallet!] }),
        client!.readContract({ ...contract, functionName: 'decimals' }),
      ])
      return { value, decimals }
    },
    retry: 1,
    staleTime: 30_000,
  })
}

export function useTokenBalance(chainId: number | undefined, wallet: Address | undefined, token: Token | undefined) {
  return useQuery(tokenBalanceOptions(usePublicClient({ chainId }), chainId, wallet, token))
}
