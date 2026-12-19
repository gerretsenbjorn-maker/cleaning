import { Lock, Sparkles } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import {
  cancelSwitchProfile,
  createHousehold,
  getState,
  joinHousehold,
  selectProfile,
  useApp,
} from '../lib/store'
import { Button, Field, inputClass } from './ui'

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-10">
      <div className="mb-8 flex items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-2xl bg-stone-800 text-white">
          <Sparkles size={22} />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-800">Cleaning</h1>
          <p className="text-sm text-stone-500">Shared household chores</p>
        </div>
      </div>
      {children}
    </div>
  )
}

function joinCodeFromUrl(): string {
  const m = location.hash.match(/join=([A-Za-z0-9-]+)/)
  return m ? m[1] : ''
}

export function Setup() {
  const initialCode = joinCodeFromUrl()
  const [mode, setMode] = useState<'choose' | 'create' | 'join'>(initialCode ? 'join' : 'choose')
  const [name, setName] = useState('Our home')
  const [me, setMe] = useState('')
  const [other, setOther] = useState('')
  const [code, setCode] = useState(initialCode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(getState().error)

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      if (location.hash.includes('join=')) history.replaceState(null, '', location.pathname)
    } catch (e) {
      setError(navigator.onLine ? (e as Error).message : 'You need an internet connection to set up.')
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'choose') {
    return (
      <Shell>
        <div className="space-y-3">
          <Button variant="primary" className="w-full py-3.5" onClick={() => setMode('create')}>
            Create a household
          </Button>
          <Button className="w-full py-3.5" onClick={() => setMode('join')}>
            Join with an invitation code
          </Button>
        </div>
        <p className="mt-6 text-sm leading-relaxed text-stone-500">
          The first person creates the household. The second person joins with the invitation code shown in
          Settings.
        </p>
      </Shell>
    )
  }

  if (mode === 'create') {
    const submit = (e: FormEvent) => {
      e.preventDefault()
      if (!me.trim()) return
      void run(() => createHousehold(name, me, other))
    }
    return (
      <Shell>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Household name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Your name">
            <input className={inputClass} value={me} onChange={(e) => setMe(e.target.value)} placeholder="Charlène" autoFocus />
          </Field>
          <Field label="The other person's name" hint="They pick this profile when they join.">
            <input className={inputClass} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Bjorn" />
          </Field>
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2 pt-2">
            <Button onClick={() => setMode('choose')}>Back</Button>
            <Button variant="primary" type="submit" className="flex-1" disabled={busy || !me.trim()}>
              {busy ? 'Creating…' : 'Create household'}
            </Button>
          </div>
        </form>
      </Shell>
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return
    void run(() => joinHousehold(code))
  }
  return (
    <Shell>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Invitation code">
          <input
            className={`${inputClass} font-mono uppercase tracking-widest`}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="ABCD-EFGH-JK"
            autoCapitalize="characters"
            autoComplete="off"
            autoFocus
          />
        </Field>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-2 pt-2">
          <Button onClick={() => setMode('choose')}>Back</Button>
          <Button variant="primary" type="submit" className="flex-1" disabled={busy || !code.trim()}>
            {busy ? 'Joining…' : 'Join household'}
          </Button>
        </div>
      </form>
    </Shell>
  )
}

export function ProfilePicker() {
  const app = useApp()
  const [chosen, setChosen] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const profiles = app.synced.profiles

  const choose = async (id: string, pinValue: string | null) => {
    setBusy(true)
    setError(null)
    try {
      const ok = await selectProfile(id, pinValue)
      if (!ok) setError('Wrong PIN.')
    } catch (e) {
      setError(navigator.onLine ? (e as Error).message : 'You need an internet connection to switch profile.')
    } finally {
      setBusy(false)
    }
  }

  const chosenProfile = profiles.find((p) => p.id === chosen)

  return (
    <Shell>
      <h2 className="mb-4 text-lg font-medium text-stone-700">Who is using this phone?</h2>
      <div className="space-y-2">
        {profiles.map((p) => (
          <button
            key={p.id}
            disabled={busy}
            onClick={() => {
              if (p.has_pin) {
                setChosen(p.id)
                setPin('')
                setError(null)
              } else void choose(p.id, null)
            }}
            className={`flex w-full items-center justify-between rounded-2xl bg-white px-5 py-4 text-left ring-1 transition active:scale-[0.99] ${
              chosen === p.id ? 'ring-stone-800' : 'ring-stone-200 hover:ring-stone-300'
            }`}
          >
            <span className="text-base font-medium text-stone-800">{p.name}</span>
            {p.has_pin && <Lock size={16} className="text-stone-400" />}
          </button>
        ))}
      </div>
      {chosenProfile && (
        <form
          className="mt-5 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void choose(chosenProfile.id, pin)
          }}
        >
          <Field label={`PIN for ${chosenProfile.name}`}>
            <input
              className={`${inputClass} tracking-[0.5em]`}
              inputMode="numeric"
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              autoFocus
            />
          </Field>
          <Button variant="primary" type="submit" className="w-full" disabled={busy || pin.length < 4}>
            Continue
          </Button>
        </form>
      )}
      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
      {app.profileId && (
        <Button variant="ghost" className="mt-6" onClick={cancelSwitchProfile}>
          Cancel
        </Button>
      )}
    </Shell>
  )
}
