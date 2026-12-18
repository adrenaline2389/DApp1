import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Token } from './tokens'
import { formatQuantity, type TransferRecord } from './transfer'

const icons = {
  logo: <><path d="m13 2-9 11h7l-1 9 10-12h-7l1-8Z" fill="currentColor" stroke="none"/></>,
  send: <><path d="m22 2-7 20-4-9-9-4 20-7Z"/><path d="M22 2 11 13"/></>,
  activity: <path d="M3 12h4l3-7 4 14 3-7h4"/>,
  wallet: <><path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a1 1 0 0 1 1 1v7a2 2 0 0 1-2 2H6a3 3 0 0 1-3-3V7"/><path d="M21 13h-5a2 2 0 0 0 0 4h5"/></>,
  down: <path d="m6 9 6 6 6-6"/>,
  right: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  northeast: <path d="M6 18 18 6M8 6h10v10"/>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
  gas: <><path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z"/></>,
  shield: <><path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  check: <path d="m5 12 4 4L19 6"/>,
}

export function Icon({ name, size = 18, className = '' }: { name: keyof typeof icons; size?: number; className?: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}>{icons[name]}</svg>
}

export function RelayArt() {
  const cube = (x: number, y: number, scale: number) => <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <path d="M0-25 38-7 0 12-38-7Z" fill="url(#art-top)" stroke="#ad91ff"/>
    <path d="M-38-7 0 12v30l-38-19Z" fill="url(#art-left)" stroke="#8365de"/>
    <path d="M38-7 0 12v30l38-19Z" fill="url(#art-right)" stroke="#a68aff"/>
  </g>
  return <svg aria-hidden="true" viewBox="0 0 520 240" className="h-full w-full overflow-visible">
    <defs>
      <radialGradient id="art-halo"><stop stopColor="#6939eb" stopOpacity=".35"/><stop offset="1" stopColor="#4820b8" stopOpacity="0"/></radialGradient>
      <linearGradient id="art-top" x1="0" y1="0" x2=".7" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="#b39aff"/><stop offset=".53" stopColor="#7955e4"/><stop offset="1" stopColor="#392471"/></linearGradient>
      <linearGradient id="art-left" x2="1" y2="1"><stop stopColor="#5a3eb5"/><stop offset="1" stopColor="#21153d"/></linearGradient>
      <linearGradient id="art-right" x2="1" y2="1"><stop stopColor="#8a5df5"/><stop offset="1" stopColor="#301c69"/></linearGradient>
      <linearGradient id="art-orbit"><stop stopColor="#6f4fcb" stopOpacity=".12"/><stop offset=".52" stopColor="#9165fa"/><stop offset="1" stopColor="#7b58e7" stopOpacity=".12"/></linearGradient>
      <pattern id="art-grid" width="32" height="32" patternUnits="userSpaceOnUse" patternTransform="matrix(1 .43 -1 .43 245 37)"><path d="M32 0H0v32" fill="none" stroke="#9877ff" strokeOpacity=".27"/></pattern>
      <radialGradient id="art-mask-fill"><stop offset=".1" stopColor="white"/><stop offset="1" stopColor="black"/></radialGradient>
      <mask id="art-mask"><ellipse cx="270" cy="135" rx="250" ry="110" fill="url(#art-mask-fill)"/></mask>
      <filter id="art-glow"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <ellipse cx="273" cy="113" rx="237" ry="120" fill="url(#art-halo)"/>
    <rect width="520" height="240" fill="url(#art-grid)" mask="url(#art-mask)"/>
    <g fill="none" stroke="url(#art-orbit)">
      <ellipse cx="267" cy="127" rx="198" ry="53" transform="rotate(-16 267 127)" strokeDasharray="3 5"/>
      <ellipse cx="267" cy="127" rx="163" ry="39" transform="rotate(-16 267 127)"/>
      <ellipse cx="267" cy="117" rx="137" ry="46" transform="rotate(16 267 117)" strokeOpacity=".6"/>
      <path d="m89 135 52 25 53-25m173-48 38-19 51 24M120 173l82 39 84-40m27 19 66-32 38 17" strokeOpacity=".65"/>
    </g>
    <g fill="#ae89ff"><circle cx="114" cy="153" r="2.2"/><circle cx="429" cy="68" r="2.4"/><circle cx="384" cy="159" r="2"/><circle cx="179" cy="55" r="2"/><circle cx="348" cy="44" r="1.6"/><circle cx="203" cy="211" r="1.5"/><circle cx="462" cy="119" r="1.6"/></g>
    <g stroke="#b595ff" strokeOpacity=".7"><path d="M144 103v10m-5-5h10m259 9v12m-6-6h12m-64-87v11m-5-5h10m-67 156v8m-4-4h8"/></g>
    {cube(151, 143, .46)}
    {cube(394, 79, .61)}
    {cube(355, 171, .34)}
    <path d="m266 113 95 43-95 46-95-46Z" fill="#4c258e" fillOpacity=".15" stroke="#7952e0" strokeOpacity=".56"/>
    <path d="m266 128 71 32-71 34-71-34Z" fill="#4f23af" fillOpacity=".2" stroke="#7750d8" strokeOpacity=".76"/>
    {cube(266, 115, 1.87)}
    <path d="m195 101 71 36 71-36" fill="none" stroke="#c5a9ff" strokeWidth="1.5" filter="url(#art-glow)"/>
    <path d="m266 36 65 31-65 33-65-33Z" fill="url(#art-top)" stroke="#cdb3ff" strokeWidth="1.2"/>
    <path d="m201 67 65 33v17l-65-32Z" fill="url(#art-left)" stroke="#9e7aeb"/>
    <path d="m331 67-65 33v17l65-32Z" fill="url(#art-right)" stroke="#ae8efa"/>
    <path d="m266 44 47 23-47 24-48-24Z" fill="#7453c5" stroke="#ddc8ff" strokeOpacity=".55"/>
    <path d="m271 51-30 16 21 3-6 12 32-15-21-4Z" fill="#f2e6ff" filter="url(#art-glow)"/>
    <path d="m211 128 28 14m-27-7 16 8m67-1 23-12" stroke="#b591ff" strokeOpacity=".8"/>
    <circle cx="308" cy="145" r="2.5" fill="#d6baff" filter="url(#art-glow)"/>
  </svg>
}

export function Modal({ title, onClose, children, busy = false }: { title: string; onClose: () => void; children: ReactNode; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); if (!busy) onClose() }} onClick={event => { if (!busy && event.target === event.currentTarget) onClose() }} aria-labelledby="dialog-title" className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-edge bg-panel p-0 text-[#f6f4ff] shadow-2xl backdrop:bg-black/70">
    <div className="p-6">
      <div className="mb-4 flex items-center justify-between gap-3"><h2 id="dialog-title" className="font-display text-2xl font-bold">{title}</h2><button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="grid size-11 place-items-center rounded-lg text-muted hover:bg-white/10"><Icon name="close"/></button></div>
      {children}
    </div>
  </dialog>
}

export const card = 'rounded-2xl border border-edge bg-panel'
export const primary = 'flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#b7a3ff] px-4 font-bold text-[#170e30] transition-colors hover:bg-[#ccbcff] disabled:cursor-not-allowed disabled:bg-[#302747] disabled:text-[#bdb2db]'

export function Coin({ token, small = false }: { token: Token; small?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#37305b] text-[10px] font-bold text-[#d5caff] ${small ? 'size-5' : 'size-7'}`}>
      {token.iconUrl && !failed
        ? <img src={token.iconUrl} alt="" onError={() => setFailed(true)} className="size-full object-contain" />
        : token.symbol.slice(0, 2)}
    </span>
  )
}

export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`

export function Transactions({ items, onSelect, connected }: {
  items: TransferRecord[]
  onSelect: (item: TransferRecord) => void
  connected: boolean
}) {
  if (!items.length) {
    return <p className="py-7 text-center text-sm text-muted">
      {connected ? 'No transfers from this app yet.' : 'Connect your wallet to see activity.'}
    </p>
  }

  return (
    <ul className="divide-y divide-edge">
      {items.map(item => (
        <li key={item.id}>
          <button type="button" onClick={() => onSelect(item)} className="flex min-h-[59px] w-full items-center gap-3 rounded-lg py-2 text-left hover:bg-white/5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#292141] text-[#c9afff]"><Icon name="northeast" size={16} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold">{item.status === 'Confirmed' ? 'Sent' : 'Transfer'} {item.token.symbol}</span>
              <span className="block truncate text-sm text-muted">{item.chain.name} · To {shortAddress(item.recipient)}</span>
            </span>
            <span className="text-right">
              <span className="block text-sm font-bold">{formatQuantity(item.amount, item.token.decimals)} {item.token.symbol}</span>
              <span className="block text-sm text-muted">{item.status}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
