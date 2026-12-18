import { useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useWeb3Modal } from '@web3modal/wagmi/react'
import { useAccount, useBalance, useConfig, usePublicClient, useSendTransaction, useSwitchChain, useWriteContract } from 'wagmi'
import { getAccount } from 'wagmi/actions'
import { mainnet } from 'wagmi/chains'
import { getBalanceQueryKey } from 'wagmi/query'
import { erc20Abi, formatUnits, type Hash } from 'viem'
import { Coin, Icon, Modal, RelayArt, Transactions, card, primary, shortAddress } from './RelayUi'
import { WalletPortfolio, portfolioKey } from './WalletPortfolio'
import { nativeEth, useTokenBalance, useTokens } from './tokens'
import {
  approvalArgs, directTokenTransfer, errorMessage, estimateTransferFee, explorerTransaction, formatQuantity,
  includesDirectTransfer, networks, parseAmount, readAllowance, tokenTransfer, transferArgs, usesTransferContract, validateRecipient,
  type TransferDraft, type TransferRecord,
} from './transfer'

const field = 'flex h-13 items-center rounded-xl border border-edge bg-field focus-within:border-accent'
const label = 'mb-2 block text-sm font-bold'

function App() {
  const { address: wallet, chainId: walletChainId, isConnected } = useAccount()
  const walletModal = useWeb3Modal()
  const config = useConfig()
  const queryClient = useQueryClient()
  const { switchChainAsync } = useSwitchChain()
  const { sendTransactionAsync } = useSendTransaction()
  const { writeContractAsync } = useWriteContract()

  const [preferredChain, setPreferredChain] = useState<number>(mainnet.id)
  const chainId = walletChainId ?? preferredChain
  const network = networks.find(item => item.id === chainId)
  const client = usePublicClient({ chainId: network?.id })
  const { tokens, catalog } = useTokens(chainId)
  const [selectedTokenAddress, setSelectedTokenAddress] = useState('')
  const token = tokens.find(item => item.address === selectedTokenAddress) ?? tokens[0]
  const nativeBalance = useBalance({ address: wallet, chainId: network?.id, query: { enabled: !!wallet && !!network } })
  const tokenBalance = useTokenBalance(network?.id, wallet, token)
  const balance = token?.isNative ? nativeBalance.data : tokenBalance.data
  const sendingAsset = token && { ...token, decimals: balance?.decimals ?? token.decimals }

  const [view, setView] = useState<'transfer' | 'activity'>('transfer')
  const [address, setAddress] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [draft, setDraft] = useState<TransferDraft | null>(null)
  const [transactions, setTransactions] = useState<TransferRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [step, setStep] = useState('')
  const [approvalHash, setApprovalHash] = useState<Hash>()
  const [maxPending, setMaxPending] = useState(false)
  const submitting = useRef(false)
  const recipientInput = useRef<HTMLInputElement>(null)

  const current = transactions.filter(item => item.sender === wallet)
  const draftActive = !!draft && wallet === draft.sender && walletChainId === draft.chain.id
  const selected = current.find(item => item.id === selectedId)
  const fee = useQuery({
    queryKey: ['relay-fee', draft?.chain.id, draft?.sender, draft?.recipient, draft?.token.address, draft?.amount.toString(), approvalHash],
    enabled: draftActive && !!client && !step,
    queryFn: () => estimateTransferFee(client!, draft!),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const feeTooHigh = fee.data !== undefined && nativeBalance.data !== undefined && draft !== null && draftActive
    && fee.data.estimate + (draft.token.isNative ? draft.amount : 0n) > nativeBalance.data.value

  function clearFeedback() {
    setError('')
    setNotice('')
    setApprovalHash(undefined)
  }

  async function changeNetwork(next: number) {
    clearFeedback()
    setDraft(null)
    setSelectedId(null)
    setAmount('')
    try {
      if (isConnected) await switchChainAsync({ chainId: next })
      else setPreferredChain(next)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  async function openWallet() {
    clearFeedback()
    try {
      await walletModal.open({ view: isConnected ? 'Account' : 'Connect' })
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  function review(event: FormEvent) {
    event.preventDefault()
    clearFeedback()
    if (!isConnected || !wallet) {
      void openWallet()
      return
    }
    if (!network) {
      void changeNetwork(mainnet.id)
      return
    }
    if (!sendingAsset || !balance || !nativeBalance.data) {
      if (nativeBalance.isError || tokenBalance.isError) {
        if (!token?.isNative) void tokenBalance.refetch()
        void nativeBalance.refetch()
        setError('Could not load the wallet balances. Retrying now.')
      } else {
        setError('Wait for the wallet balances to load, then try again.')
      }
      return
    }
    let recipient
    try {
      recipient = validateRecipient(address, wallet)
    } catch (cause) {
      setError(errorMessage(cause))
      recipientInput.current?.focus()
      return
    }
    try {
      const value = parseAmount(amount, sendingAsset)
      if (value > balance.value) throw new Error('The amount exceeds your token balance.')
      if (!nativeBalance.data.value) throw new Error(`This wallet needs ETH on ${network.name} to pay network fees.`)
      setDraft({ chain: network, sender: wallet, recipient, token: sendingAsset, amount: value })
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  async function fillMax() {
    if (!wallet || !client || !balance || !sendingAsset || !network) return
    clearFeedback()
    if (!sendingAsset.isNative) {
      setAmount(formatUnits(balance.value, balance.decimals))
      return
    }
    setMaxPending(true)
    try {
      const recipient = validateRecipient(address, wallet)
      const quote = { chain: network, sender: wallet, recipient, token: sendingAsset, amount: 1n }
      const { estimate: initialFee } = await estimateTransferFee(client, quote)
      if (balance.value <= initialFee) throw new Error('Your balance is too low to cover the network fee.')
      const { estimate: fullAmountFee } = await estimateTransferFee(client, { ...quote, amount: balance.value - initialFee })
      const { address: activeWallet, chainId: activeChain } = getAccount(config)
      if (activeWallet !== wallet || activeChain !== network.id) return
      const feeReserve = initialFee > fullAmountFee ? initialFee : fullAmountFee
      if (balance.value <= feeReserve) throw new Error('Your balance is too low to cover the network fee.')
      setAmount(formatUnits(balance.value - feeReserve, balance.decimals))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setMaxPending(false)
    }
  }

  async function confirm() {
    if (!draft || !draftActive || !client || submitting.current || feeTooHigh) return
    submitting.current = true
    setError('')
    const { chain, token, sender, recipient, amount: value } = draft
    const assertWallet = () => {
      const account = getAccount(config)
      if (account.address !== sender || account.chainId !== chain.id) {
        throw new Error(`Switch back to the wallet and ${chain.name} network shown in the review.`)
      }
    }
    let hash: Hash | undefined
    try {
      assertWallet()
      const viaTransferContract = usesTransferContract(draft)
      const direct = !token.isNative && !viaTransferContract
      if (viaTransferContract) setStep('Checking token allowance')
      const approvalRequired = viaTransferContract && await readAllowance(client, draft) < value
      if (direct) {
        setStep('Checking token transfer')
        const { result } = await client.simulateContract({ ...directTokenTransfer(draft), account: sender })
        if (!result) throw new Error('The token contract rejected the transfer.')
      }
      if (approvalRequired) {
        assertWallet()
        setStep('1 of 2 · Confirm token approval in your wallet')
        const approval = await writeContractAsync({
          account: sender,
          chainId: chain.id,
          address: token.address,
          abi: erc20Abi,
          functionName: 'approve',
          args: approvalArgs(value),
        })
        setApprovalHash(approval)
        setStep('1 of 2 · Waiting for approval confirmation')
        const receipt = await client.waitForTransactionReceipt({ hash: approval })
        if (receipt.status !== 'success') throw new Error('Token approval failed. No transfer was submitted.')
        assertWallet()
        const allowance = await readAllowance(client, draft)
        if (allowance < value) throw new Error('The approval did not grant the requested allowance.')
      }

      assertWallet()
      setStep(approvalRequired ? '2 of 2 · Confirm the transfer in your wallet' : 'Confirm the transfer in your wallet')
      hash = token.isNative
        ? await sendTransactionAsync({ account: sender, chainId: chain.id, to: recipient, value })
        : direct
          ? await writeContractAsync({ ...directTokenTransfer(draft), account: sender, chainId: chain.id })
          : await writeContractAsync({ ...tokenTransfer, account: sender, chainId: chain.id, args: transferArgs(draft) })

      const submittedHash = hash
      const id = `${chain.id}:${submittedHash}`
      const record: TransferRecord = { ...draft, id, hash: submittedHash, time: Date.now(), status: 'Pending' }
      setTransactions(items => [record, ...items])
      setDraft(null)
      setAddress('')
      setAmount('')
      setNotice('Transaction submitted. Waiting for confirmation.')
      setStep('Waiting for transaction confirmation')
      let replacedWithDifferentTransaction = false
      const receipt = await client.waitForTransactionReceipt({
        hash: submittedHash,
        onReplaced: ({ reason }) => { replacedWithDifferentTransaction = reason !== 'repriced' },
      })
      const succeeded = receipt.status === 'success' && !replacedWithDifferentTransaction
      const confirmed = succeeded && (!direct || includesDirectTransfer(receipt.logs, draft))
      const status = confirmed ? 'Confirmed' : succeeded ? 'Unverified' : 'Failed'
      setTransactions(items => items.map(item => item.id === id
        ? { ...item, hash: receipt.transactionHash, status }
        : item))
      setNotice(confirmed ? `Transfer confirmed on ${chain.name}.` : '')
      if (!confirmed) setError(succeeded ? 'The receipt did not confirm the requested token amount. Check the details in Activity.'
        : 'The transfer failed or was replaced. Check its details in Activity.')
      void queryClient.invalidateQueries({ queryKey: portfolioKey(chain.id, sender) })
      void queryClient.invalidateQueries({ queryKey: getBalanceQueryKey({ address: sender, chainId: chain.id }) })
      if (!token.isNative) void queryClient.invalidateQueries({ queryKey: ['relay-token-balance', chain.id, sender] })
    } catch (cause) {
      if (hash) {
        setTransactions(items => items.map(item => item.id === `${chain.id}:${hash}` ? { ...item, status: 'Unverified' } : item))
        setNotice('')
        setError('Confirmation is unavailable. Use the transaction link in Activity to check its status.')
      } else {
        setError(errorMessage(cause))
      }
    } finally {
      submitting.current = false
      setStep('')
    }
  }

  async function paste() {
    try {
      setAddress(await navigator.clipboard.readText())
      clearFeedback()
    } catch {
      setError('Clipboard access is unavailable. Paste directly into the address field.')
      recipientInput.current?.focus()
    }
  }

  function networkSelect(mobile = false) {
    return (
      <div className={`relative min-h-11 items-center rounded-lg border border-edge bg-panel ${mobile ? 'flex' : 'hidden sm:flex'}`}>
        <span className="pointer-events-none absolute left-2.5">
          <Coin token={nativeEth} small />
        </span>
        <select aria-label="Network" value={chainId} disabled={Boolean(step || maxPending)}
          onChange={event => void changeNetwork(Number(event.target.value))}
          className="min-h-11 appearance-none rounded-lg py-1 pr-8 pl-9 text-sm font-semibold">
          {!network && <option value={chainId} className="bg-panel">Unsupported network</option>}
          {networks.map(item => (
            <option key={item.id} value={item.id} className="bg-panel">{item.name}</option>
          ))}
        </select>
        <Icon name="down" size={14} className="pointer-events-none absolute right-2.5 text-muted" />
      </div>
    )
  }

  const mainAction = isConnected
    ? network ? 'Review transfer' : 'Switch to Ethereum'
    : 'Connect wallet'

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_64%_5%,#19132b_0%,#0b0b12_50%)]">
      <header className="border-b border-edge/85 bg-[#0d0d16]/90">
        <div className="mx-auto flex min-h-[72px] max-w-[1200px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:px-8">
          <button type="button" onClick={() => setView('transfer')} className="flex min-h-11 items-center gap-2.5 font-display text-[26px] font-bold tracking-[-0.07em]" aria-label="Relay home">
            <span className="grid size-9 place-items-center rounded-[11px] bg-[#b7a3ff] text-[#1b1037]"><Icon name="logo" size={22} /></span>
            relay<span className="-ml-2 text-accent">.</span>
          </button>
          <nav aria-label="Main navigation" className="order-3 flex w-full justify-center gap-1 sm:order-none sm:w-auto">
            {([{ key: 'transfer', title: 'Transfer', icon: 'send' }, { key: 'activity', title: 'Activity', icon: 'activity' }] as const).map(tab => (
              <button type="button" key={tab.key} aria-current={view === tab.key ? 'page' : undefined} onClick={() => setView(tab.key)}
                className={`flex min-h-11 items-center gap-2 rounded-lg px-3.5 text-sm font-bold transition-colors ${view === tab.key ? 'bg-[#241b3a] text-[#d0bfff]' : 'text-muted hover:bg-white/5'}`}>
                <Icon name={tab.icon} size={16} />{tab.title}
              </button>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {networkSelect()}
            <button type="button" onClick={() => void openWallet()} className="flex min-h-11 items-center gap-2 rounded-lg border border-[#49366d] bg-[#201732] px-3 text-sm font-bold text-[#dfd3ff] hover:bg-[#30214b]">
              <Icon name="wallet" size={17} />{wallet ? shortAddress(wallet) : 'Connect wallet'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1120px] px-4 pb-7 sm:px-8">
        <section className="relative isolate flex min-h-[230px] items-center overflow-hidden py-8 lg:min-h-[239px]" aria-labelledby="page-title">
          <div className="relative z-10">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#443365] bg-[#231936] px-3 py-1 font-display text-xs font-bold tracking-[.12em] text-[#d2bbff]">
              <span className="size-1.5 rounded-full bg-[#bd9aff] shadow-[0_0_8px_#ad82ff]" /> WEB3 TRANSFER
            </div>
            <h1 id="page-title" className="font-display text-[clamp(2.45rem,6vw,3.85rem)] leading-[1.02] font-bold tracking-[-.065em]">
              {view === 'transfer' ? 'Move crypto' : 'Track activity'}<span className="text-[#b99aff]">.</span>
            </h1>
            <p className="mt-3 max-w-[29rem] text-base text-[#bdb9d0]">
              {view === 'transfer' ? 'Send ETH and ERC-20 tokens on Ethereum and Base.' : 'Review transfers submitted through Relay.'}
            </p>
          </div>
          <div className="pointer-events-none absolute right-0 top-1/2 -z-10 hidden h-[251px] w-[49%] -translate-y-1/2 md:block"><RelayArt /></div>
        </section>
        <div className="mb-4 flex items-center justify-between gap-3 sm:hidden">
          <span className="text-sm text-muted">Network</span>
          {networkSelect(true)}
        </div>

        {view === 'transfer' ? (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.47fr)_minmax(0,1fr)]">
            <section className={`${card} min-w-0 p-5 sm:p-6`} aria-labelledby="send-title">
              <div className="mb-6 flex items-center gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-[#453363] bg-[#281e40] text-[#c6aaff]"><Icon name="send" size={20} /></span>
                <div><h2 id="send-title" className="font-display text-[23px] leading-tight font-bold tracking-[-.04em]">Send assets</h2><p className="mt-0.5 text-sm text-muted">Transfer tokens to another wallet.</p></div>
              </div>
              <form onSubmit={review} className="space-y-4">
                <div>
                  <label htmlFor="asset" className={label}>Asset</label>
                  <div className={`relative ${field}`}>
                    {token && <span className="pointer-events-none absolute left-3"><Coin key={token.iconUrl} token={token} /></span>}
                    <select id="asset" value={token?.address ?? ''} disabled={Boolean(!token || step || maxPending)}
                      onChange={event => { setSelectedTokenAddress(event.target.value); setAmount(''); clearFeedback() }}
                      className="size-full min-w-0 appearance-none rounded-xl pr-10 pl-[50px] text-sm font-bold">
                      {!token && <option value="">No assets available</option>}
                      {tokens.map(item => (
                        <option key={item.address} value={item.address} className="bg-field">{item.name} ({item.symbol})</option>
                      ))}
                    </select>
                    <Icon name="down" size={16} className="pointer-events-none absolute right-3.5 text-muted" />
                  </div>
                  {catalog.isError && <p className="mt-2 text-sm text-muted">Using the built-in token list. <button type="button" className="text-accent underline" onClick={() => void catalog.refetch()}>Retry</button></p>}
                </div>
                <div>
                  <label htmlFor="recipient" className={label}>Recipient address</label>
                  <div className={`${field} gap-1 pr-1.5`}>
                    <input ref={recipientInput} id="recipient" autoComplete="off" spellCheck={false} value={address} disabled={Boolean(step || maxPending)}
                      onChange={event => { setAddress(event.target.value); clearFeedback() }} placeholder="Enter wallet address (0x...)"
                      className="h-full min-w-0 flex-1 rounded-xl px-3.5 text-sm placeholder:text-muted focus:outline-none" />
                    <button type="button" disabled={Boolean(step || maxPending)} onClick={() => void paste()}
                      className="flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold text-accent hover:bg-white/5 disabled:opacity-60"><Icon name="copy" size={15} />Paste</button>
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
                    <label htmlFor="amount" className="text-sm font-bold">Amount</label>
                    <span className="text-sm text-muted">Balance: <span className="font-semibold text-[#e2dcf3]">{balance && token ? `${formatQuantity(balance.value, balance.decimals)} ${token.symbol}` : (token?.isNative ? nativeBalance.isError : tokenBalance.isError) ? 'Unavailable' : '—'}</span></span>
                  </div>
                  <div className="flex h-[71px] items-center gap-2 rounded-xl border border-edge bg-field px-3.5 focus-within:border-accent">
                    <input id="amount" inputMode="decimal" autoComplete="off" value={amount} disabled={Boolean(step || maxPending)}
                      onChange={event => { setAmount(event.target.value); clearFeedback() }} placeholder="0.00"
                      className="min-w-0 flex-1 font-display text-[23px] leading-7 font-bold placeholder:text-muted focus:outline-none" />
                    <span className="text-sm font-bold">{token?.symbol}</span>
                    <button type="button" disabled={Boolean(!balance || !network || step || maxPending)} onClick={() => void fillMax()}
                      className="min-h-11 rounded-lg bg-[#241a3b] px-2.5 text-sm font-bold text-accent hover:bg-[#332451] disabled:opacity-60">MAX</button>
                  </div>
                </div>
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-xl border border-edge/80 bg-[#171623] px-3 py-2 text-sm">
                  <span className="flex items-center gap-2 text-muted"><Icon name="gas" size={15} />Estimated network fee</span>
                  <span className="font-bold">{network ? 'Calculated in review' : 'Choose a supported network'}</span>
                </div>
                {!draft && error && <p role="alert" className="text-sm text-[#ffafc0]">{error}</p>}
                {!draft && notice && <p role="status" className="text-sm text-[#7de3bc]">{notice}</p>}
                {!draft && error && approvalHash && <a className="text-sm text-accent underline" href={explorerTransaction(mainnet, approvalHash)} target="_blank" rel="noopener noreferrer">View token approval</a>}
                <button type="submit" disabled={Boolean(step || maxPending || (isConnected && network && !token))} className={`${primary} w-full`}>
                  <Icon name={isConnected ? 'send' : 'wallet'} size={17} />{step || mainAction}<Icon name="right" size={17} />
                </button>
              </form>
            </section>

            <aside aria-label="Wallet overview" className="grid min-w-0 grid-cols-1 gap-5">
              <WalletPortfolio key={`${chainId}-${wallet}`} wallet={isConnected ? wallet : undefined} network={network} />

              <section className={`${card} px-5 pb-3 pt-3 sm:px-6`} aria-labelledby="recent-title">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="recent-title" className="font-display text-xl font-bold tracking-[-.035em]">Recent activity</h2>
                  <button type="button" onClick={() => setView('activity')} className="flex min-h-11 shrink-0 items-center gap-1.5 rounded text-sm font-bold text-accent hover:text-white">View all <Icon name="right" size={15} /></button>
                </div>
                <Transactions items={current.slice(0, 3)} onSelect={item => setSelectedId(item.id)} connected={isConnected} />
              </section>
            </aside>
          </div>
        ) : (
          <section className={`${card} p-5 sm:p-6`} aria-labelledby="history-title">
            <h2 id="history-title" className="font-display text-2xl font-bold">Transaction history</h2>
            <p className="mt-1 mb-3 text-sm text-muted">Transfers submitted on this page during this session.</p>
            <Transactions items={current} onSelect={item => setSelectedId(item.id)} connected={isConnected} />
          </section>
        )}
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-edge/80 pt-4 text-sm text-muted">
          <span className="flex items-center gap-2"><Icon name="shield" size={16} className="text-accent" />Transactions require wallet approval.</span>
          <span className="flex items-center gap-2"><span className={`size-1.5 rounded-full ${wallet ? 'bg-[#81dcb9]' : 'bg-muted'}`} />{network?.name ?? 'Unsupported network'}</span>
        </footer>
      </main>

      {draft && (
        <Modal title="Review transfer" onClose={() => setDraft(null)} busy={Boolean(step)}>
          <p className="mb-4 text-sm text-muted">Check the details before opening your wallet to confirm.</p>
          <dl className="space-y-3 rounded-xl border border-edge bg-field p-4 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted">Amount</dt><dd className="min-w-0 break-all text-right font-bold">{formatUnits(draft.amount, draft.token.decimals)} {draft.token.symbol}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Network</dt><dd>{draft.chain.name}</dd></div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{fee.data?.approvalRequired ? 'Estimated approval fee' : 'Estimated network fee'}</dt>
              <dd className="text-right">{fee.isFetching ? 'Estimating…' : fee.data !== undefined ? `${formatUnits(fee.data.estimate, 18)} ETH` : 'Shown in wallet'}</dd>
            </div>
            <div><dt className="text-muted">Recipient</dt><dd className="mt-1.5 font-mono break-all">{draft.recipient}</dd></div>
          </dl>
          {usesTransferContract(draft) && fee.data?.approvalRequired !== false && <p className="mt-3 text-sm text-muted">An ERC-20 transfer may need a separate approval. Check each fee in your wallet.</p>}
          {feeTooHigh && <p role="alert" className="mt-3 text-sm text-[#ffafc0]">Decrease the amount or add ETH to cover fees.</p>}
          {!draftActive && <p role="alert" className="mt-3 text-sm text-[#ffafc0]">Return to the wallet and network used to start this transfer.</p>}
          {error && <p role="alert" className="mt-3 text-sm text-[#ffafc0]">{error}</p>}
          {approvalHash && <a className="mt-3 inline-block text-sm text-accent underline" href={explorerTransaction(mainnet, approvalHash)} target="_blank" rel="noopener noreferrer">View token approval</a>}
          <button type="button" disabled={Boolean(step || fee.isFetching || feeTooHigh || !draftActive)}
            onClick={() => void confirm()} className={`${primary} mt-5 w-full`}>
            <Icon name="check" size={17} />{step || 'Confirm in wallet'}
          </button>
        </Modal>
      )}
      {selected && (
        <Modal title="Transfer details" onClose={() => setSelectedId(null)}>
          <dl className="space-y-3 rounded-xl border border-edge bg-field p-4 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted">Amount</dt><dd className="min-w-0 break-all text-right font-bold">{formatUnits(selected.amount, selected.token.decimals)} {selected.token.symbol}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Network</dt><dd>{selected.chain.name}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Date</dt><dd>{new Date(selected.time).toLocaleString()}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Status</dt><dd>{selected.status}</dd></div>
            <div><dt className="text-muted">To</dt><dd className="mt-1.5 font-mono break-all">{selected.recipient}</dd></div>
          </dl>
          <a href={explorerTransaction(selected.chain, selected.hash)} target="_blank" rel="noopener noreferrer" className={`${primary} mt-5 w-full`}>View on {selected.chain.blockExplorers.default.name} <Icon name="northeast" size={15} /></a>
        </Modal>
      )}
    </div>
  )
}

export default App
