import { useState, useEffect, useCallback, useRef } from 'react'
import { BrowserProvider, JsonRpcProvider, type Signer, ethers } from 'ethers'
import { useUGFModal } from '@tychilabs/react-ugf'
import { CONTRACT_ADDRESS, DEST_CHAIN_ID, FAUCET_URL, CAUSES } from './config'
import { ABI } from './abi'

interface DonationEntry {
  id: number
  donor: string
  cause: string
  amount: string
  timestamp: number
}

interface ToastEntry {
  key: number
  donor: string
  cause: string
  amount: string
  emoji: string
}

const RPC_URL = 'https://sepolia.base.org'
const readProvider = new JsonRpcProvider(RPC_URL)
const readContract = new ethers.Contract(CONTRACT_ADDRESS, ABI, readProvider)

function timeAgo(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

function shorten(addr: string): string {
  return addr.slice(0, 6) + '...' + addr.slice(-4)
}

function AnimatedNumber({ value }: { value: number }) {
  const [displayed, setDisplayed] = useState(0)
  useEffect(() => {
    let current = 0
    const increment = value / 32
    const timer = setInterval(() => {
      current += increment
      if (current >= value) { setDisplayed(value); clearInterval(timer) }
      else setDisplayed(current)
    }, 20)
    return () => clearInterval(timer)
  }, [value])
  return <>{displayed.toFixed(2)}</>
}

const CAUSE_STYLE: Record<string, string> = {
  education: '#ffdea9',
  health: '#3b82f6',
  climate: '#22c55e',
  relief: '#ef4444',
}

const CAUSE_TAG: Record<string, string> = {
  education: 'Education',
  health: 'Health',
  climate: 'Planet',
  relief: 'Crisis',
}

const ROW_ICONS = ['volunteer_activism', 'payments', 'eco'] as const

type Page = 'explore' | 'activity'

function App() {
  const [page, setPage] = useState<Page>('explore')
  const [signer, setSigner] = useState<Signer | null>(null)
  const [address, setAddress] = useState('')
  const [donations, setDonations] = useState<DonationEntry[]>([])
  const [totals, setTotals] = useState<Record<string, string>>({})
  const [donating, setDonating] = useState(false)
  const [selectedCause, setSelectedCause] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showPayGas, setShowPayGas] = useState(false)
  const [payGasPhase, setPayGasPhase] = useState<'preview' | 'done'>('preview')
  const { openUGF, result } = useUGFModal()
  const pendingDonation = useRef({ cause: '', amount: '' })
  const demoTimerRef = useRef<ReturnType<typeof setTimeout>>()
  const [isDemo, setIsDemo] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [toasts, setToasts] = useState<ToastEntry[]>([])
  const [lastTxHash, setLastTxHash] = useState('')
  const lastMaxId = useRef(-1)
  const toastKey = useRef(0)
  const [badges, setBadges] = useState<Record<string, boolean>>({})
  const [newBadgeCause, setNewBadgeCause] = useState('')
  const hadBadgeBefore = useRef(false)

  function computeCauseHash(causeId: string) {
    return ethers.keccak256(ethers.toUtf8Bytes(causeId))
  }

  const fetchBadges = useCallback(async () => {
    if (!address || isDemo) return
    const results: Record<string, boolean> = {}
    for (const c of CAUSES) {
      try {
        results[c.id] = await readContract.hasBadge(address, computeCauseHash(c.id))
      } catch { /* ignore */ }
    }
    setBadges(results)
  }, [address, isDemo])

  const fetchDonations = useCallback(async () => {
    try {
      const count = Number(await readContract.donationCount())
      if (count === 0) { setLoaded(true); return }
      const entries: DonationEntry[] = []
      const start = Math.max(0, count - 10)
      for (let i = count - 1; i >= start; i--) {
        const d = await readContract.donations(i)
        entries.push({
          id: i,
          donor: d.donor,
          cause: d.cause,
          amount: ethers.formatEther(d.amount),
          timestamp: Number(d.timestamp) * 1000,
        })
      }
      if (lastMaxId.current >= 0 && entries.length > 0 && entries[0].id > lastMaxId.current) {
        const newOnes = entries.filter((d) => d.id > lastMaxId.current)
        newOnes.forEach((d) => {
          const k = ++toastKey.current
          setToasts((prev) => [...prev, { key: k, donor: d.donor, cause: d.cause, amount: d.amount, emoji: ['🎉', '💚', '⭐', '🙌'][k % 4] }])
        })
      }
      if (entries.length > 0) lastMaxId.current = entries[0].id
      setDonations(entries)
      const totalsMap: Record<string, string> = {}
      for (const cause of CAUSES) {
        const total = await readContract.totalPerCause(cause.id)
        totalsMap[cause.id] = ethers.formatEther(total)
      }
      setTotals(totalsMap)
      setLoaded(true)
    } catch {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    fetchDonations()
    fetchBadges()
  }, [fetchDonations, fetchBadges])

  useEffect(() => {
    const interval = setInterval(fetchDonations, 15000)
    return () => clearInterval(interval)
  }, [fetchDonations])

  useEffect(() => {
    return () => {
      if (demoTimerRef.current) clearTimeout(demoTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!result || !pendingDonation.current.cause) return
    const { cause, amount: amt } = pendingDonation.current
    pendingDonation.current = { cause: '', amount: '' }
    setDonating(false)
    setAmount('')
    setSelectedCause('')
    if (result.txHash) setLastTxHash(result.txHash)
    fetchDonations()
    fetchBadges()
    if (!hadBadgeBefore.current) setNewBadgeCause(cause)
    if (showPayGas) {
      setPayGasPhase('done')
      const timer = setTimeout(() => {
        setShowPayGas(false)
        setPayGasPhase('preview')
        setNewBadgeCause('')
      }, 2500)
      return () => clearTimeout(timer)
    }
  }, [result, fetchDonations, fetchBadges, showPayGas])

  useEffect(() => {
    if (toasts.length === 0) return
    const t = setTimeout(() => setToasts((prev) => prev.slice(1)), 4000)
    return () => clearTimeout(t)
  }, [toasts])

  function disconnect() {
    setSigner(null)
    setAddress('')
    setIsDemo(false)
    setError('')
  }

  useEffect(() => {
    if (!window.ethereum) return
    const handleAccounts = (accounts: string[]) => {
      if (accounts.length === 0) disconnect()
    }
    const handleDisconnect = () => disconnect()
    window.ethereum.on('accountsChanged', handleAccounts)
    window.ethereum.on('disconnect', handleDisconnect)
    return () => {
      window.ethereum?.removeListener('accountsChanged', handleAccounts)
      window.ethereum?.removeListener('disconnect', handleDisconnect)
    }
  }, [])

  async function switchToBaseSepolia() {
    try {
      await window.ethereum!.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0x' + Number(DEST_CHAIN_ID).toString(16) }],
      })
    } catch (e: any) {
      if (e.code === 4902) {
        await window.ethereum!.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: '0x' + Number(DEST_CHAIN_ID).toString(16),
            chainName: 'Base Sepolia',
            rpcUrls: ['https://sepolia.base.org'],
            nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
          }],
        })
      }
    }
  }

  async function connectWallet() {
    if (!window.ethereum) {
      setError('Install MetaMask or another Web3 wallet')
      return
    }
    try {
      const provider = new BrowserProvider(window.ethereum)
      const network = await provider.getNetwork()
      if (network.chainId !== BigInt(DEST_CHAIN_ID)) {
        await switchToBaseSepolia()
      }
      const s = await provider.getSigner()
      const addr = await s.getAddress()
      setSigner(s)
      setAddress(addr)
      setError('')
    } catch {
      setError('Wallet connection rejected')
    }
  }

  function enterDemoMode() {
    const randomAddr = '0x' + Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
    setAddress(randomAddr)
    setIsDemo(true)
    setBadges({})
    setError('')
    setAmount('')
  }

  async function handleDonate() {
    if ((!signer && !isDemo) || !selectedCause || !amount) return
    setError('')
    setSuccess('')
    setLastTxHash('')
    setPayGasPhase('preview')
    setShowPayGas(true)
  }

  async function confirmPayGas() {
    if ((!signer && !isDemo) || !selectedCause || !amount) return
    hadBadgeBefore.current = isDemo ? !!badges[selectedCause] : await readContract.hasBadge(address, computeCauseHash(selectedCause)).catch(() => false)
    setDonating(true)
    setError('')
    setSuccess('')
    setNewBadgeCause('')
    pendingDonation.current = { cause: selectedCause, amount }

    if (isDemo) {
      const newId = Date.now()
      const demoEntry: DonationEntry = {
        id: newId,
        donor: address,
        cause: selectedCause,
        amount,
        timestamp: Date.now(),
      }
      const k = ++toastKey.current
      const demoEmoji = ['🎉', '💚', '⭐', '🙌'][k % 4]
      demoTimerRef.current = setTimeout(() => {
        setDonations((prev) => [demoEntry, ...prev])
        setTotals((prev) => ({ ...prev, [selectedCause]: String(Number(prev[selectedCause] || 0) + Number(amount)) }))
        setToasts((prev) => [...prev, { key: k, donor: address, cause: selectedCause, amount, emoji: demoEmoji }])
        setBadges((prev) => ({ ...prev, [selectedCause]: true }))
        if (!hadBadgeBefore.current) setNewBadgeCause(selectedCause)
        pendingDonation.current = { cause: '', amount: '' }
        setDonating(false)
        setAmount('')
        setSelectedCause('')
        setPayGasPhase('done')
        setTimeout(() => {
          setShowPayGas(false)
          setPayGasPhase('preview')
          setNewBadgeCause('')
        }, 2500)
      }, 1500)
      return
    }

    try {
      if (!signer) return
      const iface = new ethers.Interface(ABI)
      const data = iface.encodeFunctionData('donate', [
        selectedCause,
        ethers.parseEther(amount),
      ])
      await openUGF({
        signer,
        tx: {
          to: CONTRACT_ADDRESS,
          data,
          value: 0n,
        },
        destChainId: DEST_CHAIN_ID,
      })
    } catch (err: unknown) {
      pendingDonation.current = { cause: '', amount: '' }
      setDonating(false)
      const msg = err instanceof Error ? err.message : 'Transaction failed'
      setError(msg)
    }
  }

  const totalDonated = Object.values(totals).reduce((s, v) => s + Number(v), 0)
  const userDonations = address
    ? donations.filter((d) => d.donor.toLowerCase() === address.toLowerCase())
    : []
  const selectedLabel = CAUSES.find((c) => c.id === selectedCause)?.label

  function navLink(p: Page, label: string, onExtraClick?: () => void) {
    return (
      <button
        className={`font-body-sm text-body-sm transition-colors cursor-pointer ${
          page === p ? 'text-secondary-fixed border-b-2 border-secondary-fixed pb-1' : 'text-on-surface-variant hover:text-on-surface'
        }`}
        onClick={() => { setPage(p); onExtraClick?.() }}
      >
        {label}
      </button>
    )
  }

  return (
    <>
      <nav className="fixed top-0 left-0 w-full z-50 border-b border-glass-10 bg-surface/30 backdrop-blur-lg">
        <div className="flex justify-between items-center w-full px-6 py-4 max-w-container-max mx-auto">
          <button className="font-headline-lg text-headline-lg-mobile md:text-headline-lg tracking-tighter text-on-surface cursor-pointer flex items-center gap-2" onClick={() => setPage('explore')}>
            <span className="material-symbols-outlined text-secondary-fixed" style={{ fontVariationSettings: "'FILL' 1" }}>volunteer_activism</span>
            Give<span className="amber-gradient-text">Gasless</span>
          </button>
          <div className="hidden md:flex gap-8">
            {navLink('explore', 'Explore')}
            {navLink('activity', 'Activity')}
          </div>
          {signer || isDemo ? (
            <div className="flex items-center gap-4">
              <div className={`px-4 py-2 rounded-full flex items-center gap-2 border ${isDemo ? 'glass-surface-2 border-secondary-fixed/40' : 'glass-surface-2 border-secondary-fixed/20'}`}>
                <div className={`w-2 h-2 rounded-full animate-pulse ${isDemo ? 'bg-secondary-fixed' : 'bg-green-400'}`} />
                <span className="font-label-mono text-label-mono text-secondary-fixed">{isDemo ? 'Demo Mode' : shorten(address)}</span>
              </div>
              {isDemo && (
                <button
                  className="text-[10px] font-label-mono text-on-surface-variant/40 hover:text-error underline underline-offset-2 transition-colors cursor-pointer bg-transparent border-0"
                  onClick={() => { setIsDemo(false); setAddress(''); setSigner(null); setPage('explore') }}
                >
                  Exit
                </button>
              )}
            </div>
          ) : (
            <button
              className="bg-gradient-to-r from-[#ffdea9] to-[#ffba26] text-on-secondary-fixed font-label-mono text-label-mono px-6 py-2 rounded-full uppercase transition-transform active:scale-95 cursor-pointer"
              onClick={connectWallet}
            >
              Connect Wallet
            </button>
          )}
        </div>
      </nav>

      <main className="relative pt-32 pb-24 px-4 min-h-screen">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full bg-[radial-gradient(circle_at_center,rgba(108,102,255,0.15)_0%,transparent_70%)] pointer-events-none -z-10 animate-ambient" />
        <div className="absolute top-[30%] left-[20%] w-[300px] h-[300px] rounded-full bg-secondary-fixed/5 blur-[100px] pointer-events-none -z-10 animate-float opacity-50" />

        {(error || success) && (
          <div className="max-w-mobile-stage mx-auto mb-4 space-y-2">
            {error && (
              <div className="text-center text-sm font-medium py-3 px-4 rounded-xl bg-error-container/20 text-error border border-error/10">
                {error}
              </div>
            )}
            {success && (
              <div className="text-center text-sm font-medium py-3 px-4 rounded-xl bg-[#22c55e]/10 text-[#22c55e] border border-[#22c55e]/10">
                {success}
              </div>
            )}
          </div>
        )}

        {page === 'explore' ? (
          /* === EXPLORE PAGE === */
          <div key="explore" className="max-w-mobile-stage mx-auto space-y-stack-md animate-fade-in">
            {!signer ? (
              <>
                <div className="text-center mb-8 sm:mb-12">
                  <div className="w-20 h-20 mb-6 mx-auto rounded-full bg-surface-container-highest flex items-center justify-center border border-glass-10 shadow-2xl animate-enter animate-delay-1">
                    <span className="material-symbols-outlined text-4xl text-secondary-fixed animate-float" style={{ fontVariationSettings: "'FILL' 1" }}>eco</span>
                  </div>
                  <h1 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg tracking-tighter mb-2 text-on-surface animate-enter animate-delay-2">
                    Give<span className="amber-gradient-text">Gasless</span>
                  </h1>
                  <p className="font-body-md text-body-md text-on-surface-variant max-w-[320px] mx-auto leading-relaxed animate-enter animate-delay-3">
                    Donate to causes with Mock USD — <span className="text-tertiary">UGF</span> covers the gas
                  </p>
                </div>

                <section className="glass-surface-2 rounded-[32px] p-5 sm:p-8 w-full relative overflow-hidden animate-enter animate-delay-4">
                  <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-[rgba(var(--glass-r),var(--glass-g),var(--glass-b),0.2)] to-transparent" />
                  <div className="relative z-10 space-y-8">
                    <div className="space-y-4">
                      <div className="flex justify-between items-center px-2">
                        <span className="font-label-mono text-label-mono text-outline uppercase tracking-widest">Web3 PHILANTHROPY</span>
                        <span className="flex items-center gap-2 font-label-mono text-label-mono text-secondary-fixed">
                          <span className="w-2 h-2 rounded-full bg-secondary-fixed animate-pulse" />
                          READY
                        </span>
                      </div>
                      <div className="relative h-[160px] sm:h-[200px] rounded-2xl overflow-hidden bg-black/20 border border-glass-5">
                        <img className="w-full h-full object-cover opacity-60 mix-blend-screen" alt="" src="https://lh3.googleusercontent.com/aida-public/AB6AXuB90dCQar7k-CQIaUvNqZ_oFnd26IjPJgjc6eogXyi0GD1oCCwr1iYH5og8-R3X9uE-w8jvXDRYuIfkbNOIicXgdOyC6e9V81hXFIZH0CNBDdrMrKVratLHJdAqy-o2C6-L9rFgyHoqe1W-nQ9-PxABS5N-x1C6VsJLf9bAh5nH-9C4aof9QkT4SvVNC2F4OXbu6_7gX78gWTJgjnmL5v88pXPhDrFn00-I_-OWe6NaKPygGxbCy4NSyZx8Py9XlPS5VP6gZmEbNok" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                        <div className="absolute bottom-4 left-4 right-4">
                          <p className="font-body-sm text-body-sm text-glass-80">
                            Support causes without worrying about network fees or ETH requirements.
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-4">
                      <button
                        className="w-full py-4 bg-gradient-to-r from-secondary-container to-secondary-fixed-dim text-on-secondary-fixed font-headline-lg-mobile text-headline-lg-mobile rounded-2xl shadow-[0_0_20px_rgba(255,186,38,0.3)] hover:shadow-[0_0_40px_rgba(255,186,38,0.5)] transition-all active:scale-95 flex items-center justify-center gap-3 cursor-pointer"
                        onClick={connectWallet}
                      >
                        <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>account_balance_wallet</span>
                        Connect Wallet
                      </button>
                      <button
                        className="w-full py-3 border border-glass-10 hover:border-secondary-fixed/30 text-on-surface-variant hover:text-secondary-fixed rounded-2xl font-label-mono text-label-mono transition-all active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
                        onClick={enterDemoMode}
                      >
                        <span className="material-symbols-outlined text-sm">play_circle</span>
                        Try Demo — No Wallet Needed
                      </button>
                      <div className="flex items-center justify-center gap-6">
                        <a href="https://universalgasframework.com/docs" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-on-surface-variant hover-text-glass transition-colors no-underline">
                          <span className="material-symbols-outlined text-sm">menu_book</span>
                          <span className="font-label-mono text-label-mono uppercase">Read Docs</span>
                        </a>
                        <div className="w-[1px] h-4 bg-glass-10" />
                        <a href="https://universalgasframework.com" target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-on-surface-variant hover-text-glass transition-colors no-underline">
                          <span className="material-symbols-outlined text-sm">history_edu</span>
                          <span className="font-label-mono text-label-mono uppercase">Protocol</span>
                        </a>
                      </div>
                    </div>
                  </div>
                  <div className="absolute -bottom-12 -right-12 w-32 h-32 bg-secondary-fixed opacity-5 blur-[60px]" />
                </section>
              </>
            ) : (
              <>
                <section className="glass-surface-1 p-6 rounded-xl text-center space-y-2 relative overflow-hidden card-glow animate-enter animate-delay-1">
                  <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-secondary-fixed-dim/30 to-transparent" />
                  <h2 className="font-label-mono text-label-mono uppercase text-on-surface-variant tracking-widest">Total Donated</h2>
                  <div className="font-display-lg text-display-lg text-secondary-fixed"><AnimatedNumber value={totalDonated} /> TYI</div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant/60">Gas covered by UGF</p>
                </section>

                <section className="space-y-4 animate-enter animate-delay-2">
                  <h3 className="font-headline-lg text-headline-lg-mobile text-on-surface">Pick a cause</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {CAUSES.map((c, i) => {
                      const isSelected = selectedCause === c.id
                      const color = CAUSE_STYLE[c.id]
                      const delay = `animate-delay-${i + 1}`
                      return (
                        <button
                          key={c.id}
                          className={`p-4 rounded-xl text-left transition-all duration-200 active:scale-95 border-l-4 cursor-pointer card-glow animate-enter ${delay} ${
                            isSelected ? 'glass-surface-2' : 'glass-surface-1'
                          }`}
                          style={{ borderLeftColor: isSelected ? color : 'rgba(255,255,255,0.08)' }}
                          onClick={() => setSelectedCause(c.id)}
                        >
                          <div className="text-xl mb-2">{c.emoji}</div>
                          <div className="font-headline-lg-mobile text-on-surface">{c.label}</div>
                          {totals[c.id] && (
                            <div className="font-label-mono text-label-mono text-on-surface-variant mt-1">{Number(totals[c.id]).toFixed(2)} TYI raised</div>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </section>

                <section className="glass-surface-2 p-5 sm:p-6 rounded-xl space-y-5 card-glow animate-enter animate-delay-3">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="font-label-mono text-label-mono uppercase text-on-surface-variant tracking-widest">Amount</label>
                      <div className="flex gap-2">
                        {[10, 50, 100].map((val) => (
                          <button
                            key={val}
                            className="px-3 py-1 rounded-full glass-surface-1 font-label-mono text-label-mono hover:bg-secondary-fixed/10 transition-colors cursor-pointer"
                            onClick={() => setAmount(String(val))}
                          >
                            ${val}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="relative">
                      <input
                        className="w-full bg-black/20 border border-outline-variant/30 focus:border-secondary-fixed/50 rounded-xl py-4 sm:py-5 px-5 sm:px-6 font-display-lg text-display-lg text-on-surface placeholder:text-on-surface-variant/20 transition-all outline-none"
                        placeholder="0.00"
                        type="number"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                      <div className="absolute right-4 sm:right-6 top-1/2 -translate-y-1/2 font-label-mono text-on-surface-variant bg-surface-container px-2 sm:px-3 py-1 rounded-lg border border-outline-variant/30 text-[11px] sm:text-label-mono">
                        MOCK_USD
                      </div>
                    </div>
                  </div>
                  <button
                    className="w-full bg-gradient-to-r from-[#ffdea9] to-[#ffba26] text-on-secondary-fixed font-headline-lg-mobile text-headline-lg-mobile rounded-xl py-4 shadow-lg hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-3 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                    onClick={handleDonate}
                    disabled={!selectedCause || !amount || donating}
                  >
                    <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>volunteer_activism</span>
                    {donating ? 'Processing...' : `Donate${selectedLabel ? ` to ${selectedLabel}` : ''}`}
                  </button>
                  <div className="text-center">
                    <a className="font-label-mono text-label-mono text-on-surface-variant/40 hover:text-secondary-fixed transition-colors underline underline-offset-4" href={FAUCET_URL} target="_blank" rel="noopener noreferrer">
                      Need test tokens? Visit Faucet
                    </a>
                  </div>
                  </section>

                  {/* Badge Gallery */}
                  <section className="glass-surface-1 rounded-xl p-5 sm:p-6 space-y-4 card-glow animate-enter animate-delay-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-label-mono text-label-mono uppercase text-on-surface-variant tracking-widest">
                        Supporter Badges
                      </h3>
                      <span className="text-[10px] font-label-mono uppercase px-2 py-0.5 rounded-full bg-secondary-fixed/10 text-secondary-fixed">
                        {Object.values(badges).filter(Boolean).length}/{CAUSES.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {CAUSES.map((c) => {
                        const earned = badges[c.id]
                        const color = CAUSE_STYLE[c.id]
                        return (
                          <div
                            key={c.id}
                            className={`relative rounded-xl p-4 text-center transition-all duration-500 ${
                              earned ? 'glass-surface-2 border-l-2' : 'glass-surface-1 opacity-40'
                            }`}
                            style={earned ? { borderLeftColor: color } : undefined}
                          >
                            <div className={`text-3xl mb-2 transition-all duration-500 ${earned ? 'scale-100' : 'scale-90 grayscale'}`}>
                              {c.emoji}
                            </div>
                            <div className={`font-label-mono text-label-mono uppercase ${earned ? 'text-on-surface' : 'text-on-surface-variant'}`}>
                              {c.label}
                            </div>
                            {earned && (
                              <div className="absolute top-2 right-2 w-3 h-3 rounded-full" style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}` }} />
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </section>

              </>
            )}
          </div>
        ) : (
          /* === ACTIVITY PAGE === */
          <div key="activity" className="max-w-mobile-stage mx-auto space-y-stack-lg animate-fade-in">
            <div className="space-y-base animate-enter animate-delay-1">
              <h1 className="font-headline-lg text-headline-lg md:text-headline-lg text-on-surface">Recent Activity</h1>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Real-time gasless contributions helping causes worldwide.</p>
            </div>

            <div className="glass-surface-1 rounded-xl overflow-hidden animate-enter animate-delay-2">
              <div className="p-6 border-b border-glass-5 flex justify-between items-center">
                <span className="font-label-mono text-label-mono uppercase text-on-surface-variant tracking-widest">Live Stream</span>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-secondary-fixed shadow-[0_0_8px_#ffba26]" />
                  <span className="font-label-mono text-label-mono text-secondary-fixed">Live</span>
                </div>
              </div>
              <div className="divide-y divide-[rgba(var(--glass-r),var(--glass-g),var(--glass-b),0.05)]">
                {donations.length === 0 && !loaded ? (
                  <div className="p-8 sm:p-12 space-y-4">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="flex items-center gap-4 animate-pulse">
                        <div className="w-10 h-10 rounded-full bg-glass-5" />
                        <div className="flex-1 space-y-2">
                          <div className="h-3 w-24 rounded bg-glass-5" />
                          <div className="h-2 w-16 rounded bg-glass-5" />
                        </div>
                        <div className="h-4 w-16 rounded bg-glass-5" />
                      </div>
                    ))}
                  </div>
                ) : donations.length === 0 ? (
                  <div className="p-8 sm:p-12 flex flex-col items-center justify-center text-center space-y-4">
                    <div className="w-14 h-14 rounded-full glass-surface-2 flex items-center justify-center text-on-surface-variant/30">
                      <span className="material-symbols-outlined text-3xl">history</span>
                    </div>
                    <div className="space-y-1">
                      <h3 className="font-body-md text-body-md text-on-surface font-semibold">No donations yet</h3>
                      <p className="font-body-sm text-body-sm text-on-surface-variant max-w-[280px]">Your personal donation history will appear here once you make your first gift.</p>
                    </div>
                    {!signer && (
                      <button
                        className="px-6 py-3 border border-secondary-fixed/30 rounded-lg font-label-mono text-label-mono text-secondary-fixed hover:bg-secondary-fixed/5 transition-all active:scale-95 cursor-pointer"
                        onClick={connectWallet}
                      >
                        Start Giving
                      </button>
                    )}
                  </div>
                ) : (
                  donations.map((d, i) => {
                    const isUser = address && d.donor.toLowerCase() === address.toLowerCase()
                    const delay = i < 6 ? `animate-delay-${Math.min(i + 3, 6)}` : ''
                    return (
                      <div key={d.id} className={`p-4 flex items-center justify-between transition-all duration-300 ${isUser ? 'bg-secondary-fixed/5' : 'hover-bg-glass-5'} animate-enter ${delay}`}>
                        <div className="flex items-center gap-4 min-w-0">
                          <div className="w-10 h-10 rounded-full glass-surface-2 flex items-center justify-center text-secondary-fixed flex-shrink-0">
                            <span className="material-symbols-outlined" style={i % 3 === 0 ? { fontVariationSettings: "'FILL' 1" } : undefined}>
                              {ROW_ICONS[i % ROW_ICONS.length]}
                            </span>
                          </div>
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-label-mono text-label-mono text-on-surface">{shorten(d.donor)}</span>
                              {isUser && (
                                <span className="text-[9px] font-label-mono uppercase px-1.5 py-0.5 rounded bg-secondary-fixed/20 text-secondary-fixed">You</span>
                              )}
                            </div>
                            <span className="text-[10px] font-label-mono uppercase mt-1 px-2 py-0.5 rounded inline-block w-fit bg-secondary-container/10 text-secondary-container">
                              {CAUSE_TAG[d.cause] || d.cause}
                            </span>
                          </div>
                        </div>
                        <div className="text-right flex-shrink-0 ml-4">
                          <div className="font-headline-lg-mobile text-headline-lg-mobile text-secondary-fixed-dim">+${Number(d.amount).toFixed(2)}</div>
                          <div className="font-label-mono text-[10px] text-on-surface-variant opacity-60">{timeAgo(d.timestamp)}</div>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

            </div>
          </div>
        )}
      </main>

      {showPayGas && (
        <div className="fixed inset-0 z-[60] bg-surface-dim/80 backdrop-blur-md flex items-end md:items-center justify-center animate-fade-in" onClick={() => { if (!donating && payGasPhase !== 'done') setShowPayGas(false) }}>
          <div className="w-full max-w-[360px] glass-surface-3 rounded-t-[32px] md:rounded-[32px] overflow-hidden shadow-2xl relative animate-scale-in" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center pt-3 pb-1 md:hidden">
              <div className="w-12 h-1.5 bg-glass-20 rounded-full" />
            </div>
            <div className="px-6 pt-6 pb-4 flex justify-between items-center">
              <h2 className="font-headline-lg text-headline-lg-mobile md:text-headline-lg tracking-tight text-on-surface">
                {payGasPhase === 'done' ? 'Complete!' : donating ? 'Processing...' : 'Pay Gas'}
              </h2>
              {!donating && payGasPhase !== 'done' && (
                <button className="p-2 hover-bg-glass-10 rounded-full transition-colors cursor-pointer" onClick={() => setShowPayGas(false)}>
                  <span className="material-symbols-outlined text-on-surface-variant">close</span>
                </button>
              )}
            </div>
            <div className="px-6 pb-8 space-y-6">
              {payGasPhase === 'done' ? (
                <div className="flex flex-col items-center justify-center py-8 space-y-5">
                  <div className="w-20 h-20 rounded-full bg-[#22c55e]/10 flex items-center justify-center border-2 border-[#22c55e] animate-pulse-slow">
                    <span className="material-symbols-outlined text-5xl text-[#22c55e]" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                  </div>
                  <div className="text-center space-y-2">
                    <h3 className="font-headline-lg text-headline-lg-mobile text-on-surface">Donation Sent!</h3>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">{amount} MOCK_USD to {selectedLabel || selectedCause}</p>
                    <p className="font-body-sm text-body-sm text-[#22c55e]">Gas covered by UGF</p>
                  </div>
                  {newBadgeCause === selectedCause && newBadgeCause && (() => {
                    const causeInfo = CAUSES.find((c) => c.id === newBadgeCause)
                    const color = CAUSE_STYLE[newBadgeCause]
                    return (
                      <div className="flex flex-col items-center gap-2 animate-badge-reveal">
                        <div className="relative">
                          <div className="w-16 h-16 rounded-full flex items-center justify-center text-4xl animate-badge-glow" style={{ boxShadow: `0 0 30px ${color}40`, backgroundColor: `${color}15` }}>
                            {causeInfo?.emoji}
                          </div>
                          <div className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-[#22c55e] flex items-center justify-center">
                            <span className="material-symbols-outlined text-sm text-white" style={{ fontVariationSettings: "'FILL' 1" }}>stars</span>
                          </div>
                        </div>
                        <span className="font-label-mono text-label-mono uppercase text-secondary-fixed">New Badge Earned</span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant -mt-1">{causeInfo?.label} Supporter</span>
                      </div>
                    )
                  })()}
                  {lastTxHash && (
                    <a
                      href={`https://sepolia.basescan.org/tx/${lastTxHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 font-label-mono text-label-mono text-secondary-fixed hover-text-glass transition-colors underline underline-offset-4"
                    >
                      <span className="material-symbols-outlined text-sm">open_in_new</span>
                      View on BaseScan
                    </a>
                  )}
                </div>
              ) : donating ? (
                <div className="flex flex-col items-center justify-center py-12 space-y-6">
                  <div className="w-20 h-20 rounded-full glass-surface-2 flex items-center justify-center">
                    <div className="w-8 h-8 border-2 border-secondary-fixed border-t-transparent rounded-full animate-spin" />
                  </div>
                  <div className="text-center space-y-2">
                    <h3 className="font-headline-lg text-headline-lg-mobile text-on-surface">Processing</h3>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">Sign the transaction in your wallet to continue.</p>
                  </div>
                  {error && (
                    <div className="w-full text-center text-body-sm py-3 px-4 rounded-xl bg-error-container/20 text-error border border-error/10">
                      {error}
                    </div>
                  )}
                  <button
                    className="w-full py-4 rounded-xl border border-glass-10 hover-bg-glass-5 text-on-surface-variant font-medium text-body-sm transition-all cursor-pointer"
                    onClick={() => {
                      setShowPayGas(false)
                      setDonating(false)
                      setPayGasPhase('preview')
                    }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <>
                  {error && (
                    <div className="w-full text-center text-body-sm py-3 px-4 rounded-xl bg-error-container/20 text-error border border-error/10">
                      {error}
                    </div>
                  )}
                  <div className="glass-surface-2 p-4 rounded-2xl space-y-4 border-t border-glass-20">
                    <div className="flex justify-between items-center">
                      <span className="font-label-mono text-label-mono text-on-surface-variant">GAS COST</span>
                      <span className="font-label-mono text-label-mono text-secondary-fixed">ESTIMATED</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full accent-gradient-amber flex items-center justify-center text-on-secondary-fixed font-bold">
                        <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>local_gas_station</span>
                      </div>
                      <div>
                        <div className="font-headline-lg text-headline-lg-mobile text-on-surface">Covered by UGF</div>
                        <div className="font-label-mono text-label-mono text-on-surface-variant">No ETH needed</div>
                      </div>
                    </div>
                  </div>

                  <div className="glass-surface-2 p-4 rounded-2xl space-y-3 border-t border-glass-20">
                    <div className="flex justify-between items-center">
                      <span className="font-label-mono text-label-mono text-on-surface-variant">DONATION</span>
                      <span className="font-label-mono text-label-mono text-secondary-fixed">{amount} MOCK_USD</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full glass-surface-2 flex items-center justify-center text-secondary-fixed">
                        <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>volunteer_activism</span>
                      </div>
                      <div>
                        <div className="font-headline-lg text-headline-lg-mobile text-on-surface">{selectedLabel || selectedCause}</div>
                        <div className="font-label-mono text-label-mono text-on-surface-variant">via UGF Relayer</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <label className="font-label-mono text-label-mono text-on-surface-variant ml-1">PAYING WITH</label>
                    <div className="glass-surface-2 p-4 rounded-xl flex justify-between items-center border-l-2 border-secondary-fixed">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-glass-10 flex items-center justify-center">
                          <span className="material-symbols-outlined text-secondary-fixed" style={{ fontVariationSettings: "'FILL' 1" }}>currency_exchange</span>
                        </div>
                        <div>
                          <div className="font-body-md text-on-surface font-semibold">TYI_MOCK_USD</div>
                          <div className="font-label-mono text-label-mono text-on-surface-variant">You donated: ${userDonations.reduce((s, d) => s + Number(d.amount), 0).toFixed(2)}</div>
                        </div>
                      </div>
                      <span className="material-symbols-outlined text-on-surface-variant">expand_more</span>
                    </div>
                  </div>

                  <div className="space-y-3 pt-4">
                    <button
                      className="w-full py-4 rounded-xl accent-gradient-amber text-on-secondary-fixed font-bold uppercase tracking-widest text-label-mono glow-pulse active:scale-95 transition-all cursor-pointer"
                      onClick={confirmPayGas}
                    >
                      Confirm Payment
                    </button>
                    <button className="w-full py-4 rounded-xl border border-glass-10 hover-bg-glass-5 text-on-surface-variant font-medium text-body-sm transition-all flex items-center justify-center gap-2 cursor-pointer" onClick={() => setShowPayGas(false)}>
                      Cancel
                    </button>
                  </div>

                  <p className="text-center font-body-sm text-on-primary-container/60 px-4">
                    Gasless transactions are processed via UGF relayers for optimal speed and zero ETH requirements.
                  </p>
                </>
              )}
            </div>
            <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-64 h-64 bg-secondary-container/10 blur-[80px] rounded-full pointer-events-none" />
          </div>
        </div>
      )}

      {toasts.length > 0 && (
        <div className="fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-[70] flex flex-col gap-2 w-full max-w-[400px] px-4 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.key}
              className="pointer-events-auto glass-surface-3 rounded-xl p-4 flex items-center gap-3 animate-slide-up shadow-2xl cursor-pointer"
              onClick={() => setToasts((prev) => prev.filter((x) => x.key !== t.key))}
            >
              <div className="w-10 h-10 rounded-full glass-surface-2 flex items-center justify-center text-lg flex-shrink-0">{t.emoji}</div>
              <div className="flex-1 min-w-0">
                <div className="font-label-mono text-label-mono text-on-surface">{shorten(t.donor)}</div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[10px] font-label-mono uppercase px-1.5 py-0.5 rounded bg-secondary-container/10 text-secondary-container">{CAUSE_TAG[t.cause] || t.cause}</span>
                </div>
              </div>
              <div className="font-body-sm text-body-sm font-semibold text-secondary-fixed-dim flex-shrink-0">+${Number(t.amount).toFixed(2)}</div>
              <button className="text-on-surface-variant/30 hover:text-on-surface-variant transition-colors flex-shrink-0 p-1 cursor-pointer" onClick={(e) => { e.stopPropagation(); setToasts((prev) => prev.filter((x) => x.key !== t.key)) }}>
                <span className="material-symbols-outlined text-sm">close</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <footer className="w-full py-12 border-t border-outline-variant/30 bg-background">
        <div className="max-w-container-max mx-auto px-8 flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex flex-col gap-2">
            <div className="font-headline-lg text-on-surface">GiveGasless</div>
            <p className="font-body-sm text-body-sm text-on-surface-variant">&copy; {new Date().getFullYear()} GiveGasless. Built for the future of philanthropy.</p>
          </div>
          <div className="flex gap-8">
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="https://universalgasframework.com/docs" target="_blank" rel="noopener noreferrer">Docs</a>
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href={`https://sepolia.basescan.org/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noopener noreferrer">Etherscan</a>
            <a className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="https://universalgasframework.com/faucets" target="_blank" rel="noopener noreferrer">Faucet</a>
          </div>
        </div>
      </footer>

      <nav className="md:hidden fixed bottom-0 left-0 w-full z-50 rounded-t-xl bg-surface-container/60 backdrop-blur-2xl border-t border-glass-15 shadow-[0_-8px_30px_rgb(0,0,0,0.5)]">
        <div className="flex justify-around items-center px-4 py-3 pb-safe">
          <button
            className={`flex flex-col items-center justify-center transition-all active:scale-90 cursor-pointer ${
              page === 'explore' ? 'bg-secondary-container/20 text-secondary-fixed rounded-xl px-4 py-1' : 'text-on-surface-variant/60 hover:text-secondary-fixed-dim'
            }`}
            onClick={() => setPage('explore')}
          >
            <span className="material-symbols-outlined" style={page === 'explore' ? { fontVariationSettings: "'FILL' 1" } : undefined}>home</span>
            <span className="font-label-mono text-label-mono uppercase mt-1">Home</span>
          </button>
          <button
            className={`flex flex-col items-center justify-center transition-all active:scale-90 cursor-pointer ${
              page === 'activity' ? 'bg-secondary-container/20 text-secondary-fixed rounded-xl px-4 py-1' : 'text-on-surface-variant/60 hover:text-secondary-fixed-dim'
            }`}
            onClick={() => setPage('activity')}
          >
            <span className="material-symbols-outlined" style={page === 'activity' ? { fontVariationSettings: "'FILL' 1" } : undefined}>receipt_long</span>
            <span className="font-label-mono text-label-mono uppercase mt-1">Activity</span>
          </button>
        </div>
      </nav>
    </>
  )
}

export default App
