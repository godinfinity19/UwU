/** Shown when Supabase env vars are missing so the app never hard-crashes. */
export function SetupNotice() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="card w-full max-w-2xl p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-md bg-card2 text-2xl">
            ⚙️
          </span>
          <div>
            <h1 className="font-display text-xl font-semibold">محتاج نظبّط Supabase الأول</h1>
            <p className="text-sm text-muted">التطبيق شغّال، بس لسه مش متوصّل بقاعدة البيانات.</p>
          </div>
        </div>

        <ol className="mb-6 list-decimal space-y-2 ps-6 text-base text-fg">
          <li>
            اعمل مشروع مجاني على <span className="font-semibold">Supabase</span> وخُد الـ URL والمفاتيح.
          </li>
          <li>
            انسخ <code className="ltr rounded-sm bg-card2 px-1">app/.env.example</code> إلى{' '}
            <code className="ltr rounded-sm bg-card2 px-1">app/.env.local</code> واملأ القيم.
          </li>
          <li>طبّق ملفات الـ migrations والـ seed من مجلد <code className="ltr rounded-sm bg-card2 px-1">supabase/</code>.</li>
          <li>أعد تشغيل السيرفر: <code className="ltr rounded-sm bg-card2 px-1">npm run dev</code>.</li>
        </ol>

        {/* `bg-tile` (not `bg-fg`) so the block stays near-black — and its white
            text readable — in the dark theme too, where `--fg` is white. */}
        <pre className="ltr overflow-x-auto rounded-lg bg-tile p-4 text-xs text-white">
          {`NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...`}
        </pre>

        <p className="mt-6 text-sm text-muted">
          التفاصيل الكاملة في <code className="ltr">README.md</code> و{' '}
          <code className="ltr">supabase/README.md</code>.
        </p>
      </div>
    </main>
  )
}
