import { useState } from 'react'
import { InputScreen } from './ui/InputScreen.tsx'

type LoadedSpec = {
  rawText: string
  sourceName: string
}

export default function App() {
  const [spec, setSpec] = useState<LoadedSpec | null>(null)

  return (
    <main>
      <InputScreen
        onSpecLoaded={(rawText, sourceName) => setSpec({ rawText, sourceName })}
      />
      {spec ? (
        <p className="mx-auto w-full max-w-2xl px-4 pb-10 text-sm text-slate-600">
          Loaded{' '}
          <span className="font-medium text-slate-900">{spec.sourceName}</span>{' '}
          ({spec.rawText.length.toLocaleString()} characters). Parsing comes
          later.
        </p>
      ) : null}
    </main>
  )
}
