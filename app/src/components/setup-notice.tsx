/** Shown when Supabase env vars are missing so the app never hard-crashes. */
export function SetupNotice() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="card w-full max-w-2xl p-8">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-warning/10 text-2xl">
            ⚙️
          </span>
          <div>
            <h1 className="text-xl font-bold">محتاج نظبّط Supabase الأول</h1>
            <p className="text-sm text-muted">التطبيق شغّال، بس لسه مش متوصّل بقاعدة البيانات.</p>
          </div>
        </div>

        <ol className="mb-4 list-decimal space-y-2 ps-6 text-sm text-fg">
          <li>
            اعمل مشروع مجاني على <span className="font-semibold">Supabase</span> وخُد الـ URL والمفاتيح.
          </li>
          <li>
            انسخ <code className="rounded bg-bg px-1">app/.env.example</code> إلى{' '}
            <code className="rounded bg-bg px-1">app/.env.local</code> واملأ القيم.
          </li>
          <li>طبّق ملفات الـ migrations والـ seed من مجلد <code className="rounded bg-bg px-1">supabase/</code>.</li>
          <li>أعد تشغيل السيرفر: <code className="rounded bg-bg px-1">npm run dev</code>.</li>
        </ol>

        <pre className="ltr overflow-x-auto rounded-lg bg-fg/95 p-4 text-xs text-white">
          {`NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...`}
        </pre>

        <p className="mt-4 text-xs text-muted">
          التفاصيل الكاملة في <code>README.md</code> و <code>supabase/README.md</code>.
        </p>
      </div>
    </main>
  )
}
