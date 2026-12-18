import {
  BaseError, encodeFunctionData, erc20Abi, formatUnits, getAddress, isAddress, parseAbi, parseEventLogs, parseUnits, zeroAddress,
  type Address, type Hash, type TransactionReceipt,
} from 'viem'
import { estimateL1Fee } from 'viem/op-stack'
import { base, mainnet } from 'wagmi/chains'
import type { usePublicClient } from 'wagmi'
import { transferContractABI, transferContractAddress } from './contracts'
import type { Token } from './tokens'

export interface TransferDraft {
  chain: TransferNetwork
  sender: Address
  recipient: Address
  token: Token
  amount: bigint
}

export interface TransferRecord extends TransferDraft {
  id: string
  hash: Hash
  time: number
  status: 'Pending' | 'Confirmed' | 'Failed' | 'Unverified'
}

export const networks = [mainnet, base] as const
export type TransferNetwork = (typeof networks)[number]
export const explorerTransaction = (chain: TransferNetwork, hash: Hash) => `${chain.blockExplorers.default.url}/tx/${hash}`
export const usesTransferContract = ({ chain, token }: TransferDraft) => chain.id === mainnet.id && !token.isNative
export const approvalArgs = (amount: bigint) => [transferContractAddress, amount] as const
export const transferArgs = ({ token, recipient, amount }: TransferDraft) => [token.address, recipient, amount] as const

type TransferClient = NonNullable<ReturnType<typeof usePublicClient>>

export function readAllowance(client: TransferClient, { sender, token }: TransferDraft) {
  return client.readContract({
    address: token.address,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [sender, transferContractAddress],
  })
}

export function directTokenTransfer({ token, recipient, amount }: TransferDraft) {
  return { address: token.address, abi: erc20Abi, functionName: 'transfer', args: [recipient, amount] } as const
}

export function includesDirectTransfer(logs: TransactionReceipt['logs'], draft: TransferDraft) {
  const { token, sender, recipient, amount } = draft
  return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs })
    .some(log => log.address.toLowerCase() === token.address.toLowerCase()
      && log.args.from.toLowerCase() === sender.toLowerCase()
      && log.args.to.toLowerCase() === recipient.toLowerCase()
      && log.args.value === amount)
}

const operatorFeeAbi = parseAbi(['function getOperatorFee(uint256 gasUsed) view returns (uint256)'])

export function formatQuantity(amount: bigint, decimals: number) {
  const [whole, fraction = ''] = formatUnits(amount, decimals).split('.')
  const visibleFraction = fraction.slice(0, 6).replace(/0+$/, '')
  if (amount > 0n && whole === '0' && !visibleFraction) return '<0.000001'
  return visibleFraction ? `${BigInt(whole).toLocaleString('en-US')}.${visibleFraction}` : BigInt(whole).toLocaleString('en-US')
}

export function validateRecipient(value: string, sender: Address) {
  const trimmed = value.trim()
  if (!isAddress(trimmed)) throw new Error('Enter a valid Ethereum wallet address.')
  const recipient = getAddress(trimmed)
  if (recipient === zeroAddress || recipient.toLowerCase() === sender.toLowerCase()) {
    throw new Error('Enter a recipient other than your own wallet or the zero address.')
  }
  return recipient
}

export function parseAmount(value: string, token: Token) {
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value)) throw new Error('Enter an amount greater than zero.')
  if ((value.split('.')[1]?.length ?? 0) > token.decimals) {
    throw new Error(`${token.symbol} supports up to ${token.decimals} decimal places.`)
  }
  const amount = parseUnits(value, token.decimals)
  if (amount <= 0n) throw new Error('Enter an amount greater than zero.')
  return amount
}

export function errorMessage(error: unknown) {
  if (error instanceof BaseError) return error.shortMessage
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export async function estimateTransferFee(client: TransferClient, draft: TransferDraft) {
  const { chain, sender, recipient, token, amount } = draft
  let request: { account: Address; to: Address; value?: bigint; data?: Hash }
  const approvalRequired = usesTransferContract(draft) && await readAllowance(client, draft) < amount
  if (token.isNative) {
    request = { account: sender, to: recipient, value: amount }
  } else if (approvalRequired) {
    request = {
      account: sender,
      to: token.address,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: approvalArgs(amount) }),
    }
  } else if (usesTransferContract(draft)) {
    request = { account: sender, to: transferContractAddress, data: encodeFunctionData({ ...tokenTransfer, args: transferArgs(draft) }) }
  } else {
    request = { account: sender, to: token.address, data: encodeFunctionData(directTokenTransfer(draft)) }
  }
  const [gas, fees] = await Promise.all([client.estimateGas(request), client.estimateFeesPerGas()])
  const executionFee = gas * fees.maxFeePerGas
  if (chain.id !== base.id) return { estimate: executionFee, approvalRequired }

  const [l1Fee, operatorFee] = await Promise.all([
    estimateL1Fee(client, { chain: base, ...request }),
    client.readContract({
      address: base.contracts.gasPriceOracle.address,
      abi: operatorFeeAbi,
      functionName: 'getOperatorFee',
      args: [gas],
    }),
  ])
  return { estimate: executionFee + l1Fee + operatorFee, approvalRequired }
}

export const tokenTransfer = {
  address: transferContractAddress,
  abi: transferContractABI,
  functionName: 'transferERC20',
} as const
