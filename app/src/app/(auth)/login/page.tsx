import { Suspense } from 'react'
import { LoginForm } from './login-form'

// useSearchParams() inside the form requires a Suspense boundary at build time.
export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-bg" />}>
      <LoginForm />
    </Suspense>
  )
}
