import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import './index.css'
import App from './App.tsx'
import {
  createSpeclensQueryClient,
  localStoragePersister,
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_MAX_AGE,
} from './ui/queryClient.ts'

const queryClient = createSpeclensQueryClient()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: localStoragePersister,
        maxAge: QUERY_CACHE_MAX_AGE,
        buster: QUERY_CACHE_BUSTER,
      }}
    >
      <App />
    </PersistQueryClientProvider>
  </StrictMode>,
)
