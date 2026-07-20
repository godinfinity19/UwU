import type { SecretKey } from '@/lib/secrets'
import type { CredentialField, PlatformId, PlatformMeta } from './types'

/**
 * Static platform registry — the single source of truth for what each platform
 * needs to connect (Constitution §2: one source of truth). UI renders forms from
 * this; status/actions iterate its fields. Adding a platform = adding an entry.
 *
 * Type-only vault import: keys are literals checked against SecretKey at compile
 * time, so this module stays free of server-only runtime deps (client-safe).
 */

// Compile-time guarantee that every vaultKey is a real SECRET_KEYS value, so
// server actions can pass it straight to the vault without runtime guessing.
type RegistryField = CredentialField & { vaultKey: SecretKey }
type RegistryMeta = PlatformMeta & { fields: RegistryField[] }

/** Render/iteration order for the Connections page. */
export const PLATFORM_ORDER: PlatformId[] = ['youtube', 'facebook', 'instagram', 'threads', 'tiktok', 'snapchat']

export const PLATFORM_REGISTRY: Record<PlatformId, PlatformMeta> = {
  youtube: {
    id: 'youtube',
    labelAr: 'يوتيوب',
    brandColor: '#FF0000',
    docsUrl: 'https://developers.google.com/youtube/v3',
    descriptionAr: 'سجّل الدخول من الداشبورد لنشر الفيديوهات وقراءة إحصائيات القناة عبر YouTube Data API v3.',
    hasInsights: true,
    fields: [
      {
        vaultKey: 'youtube_data_api_key',
        labelAr: 'مفتاح YouTube Data API',
        hintAr: 'Google Cloud Console → APIs → YouTube Data API v3 → API Key',
        placeholder: 'AIza…',
        secret: true,
        required: true,
      },
      {
        vaultKey: 'youtube_channel_id',
        labelAr: 'معرف القناة',
        hintAr: 'YouTube Studio → الإعدادات → القناة → معرف القناة (يبدأ بـ UC…)',
        placeholder: 'UCxxxxxxxxxxxxxxxxxxxxxx',
        secret: false,
        required: true,
      },
    ],
  },
  facebook: {
    id: 'facebook',
    labelAr: 'فيسبوك',
    brandColor: '#1877F2',
    docsUrl: 'https://developers.facebook.com/docs/video-api/guides/reels-publishing',
    descriptionAr: 'سجّل الدخول من الداشبورد لنشر الـ Reels وقراءة تفاعل الصفحة عبر Graph API.',
    hasInsights: true,
    fields: [
      {
        vaultKey: 'facebook_page_id',
        labelAr: 'معرف الصفحة',
        hintAr: 'من إعدادات الصفحة → حول الصفحة، أو من Graph API: ‏/me/accounts',
        placeholder: '1234567890',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'facebook_page_token',
        labelAr: 'توكن الصفحة (Page Access Token)',
        hintAr: 'Graph API Explorer أو System User token بصلاحيات pages_read_engagement + pages_show_list',
        placeholder: 'EAAG…',
        secret: true,
        required: true,
      },
      {
        vaultKey: 'meta_app_id',
        labelAr: 'معرف تطبيق Meta (App ID)',
        hintAr: 'Meta App Dashboard → App Settings → Basic → App ID',
        secret: false,
        required: false,
      },
      {
        vaultKey: 'meta_app_secret',
        labelAr: 'سر تطبيق Meta (App Secret)',
        hintAr: 'Meta App Dashboard → App Settings → Basic — يستخدم لتوليد توكن طويل الأمد',
        secret: true,
        required: false,
      },
    ],
  },
  instagram: {
    id: 'instagram',
    labelAr: 'إنستجرام',
    brandColor: '#E4405F',
    docsUrl: 'https://developers.facebook.com/docs/instagram-platform/instagram-graph-api',
    descriptionAr:
      'سجّل الدخول من الداشبورد بنفس تطبيق Meta بتاع فيسبوك — بيرجّع توكن إنستجرام مستقل ويخزّنه مشفّرًا.',
    hasInsights: false,
    fields: [
      {
        vaultKey: 'instagram_business_id',
        labelAr: 'معرف حساب الأعمال (Instagram Business ID)',
        hintAr:
          'مرتبط بصفحة فيسبوك — Graph: ‏/{page-id}?fields=instagram_business_account مع صلاحيات instagram_basic + instagram_content_publish',
        placeholder: '17841400000000000',
        secret: false,
        required: true,
      },
    ],
  },
  threads: {
    id: 'threads',
    labelAr: 'ثريدز',
    brandColor: '#000000',
    docsUrl: 'https://developers.facebook.com/docs/threads',
    descriptionAr: 'نشر المنشورات عبر Threads API الرسمي — بتوكن مستقل عن فيسبوك.',
    hasInsights: false,
    fields: [
      {
        vaultKey: 'threads_user_id',
        labelAr: 'معرف مستخدم Threads',
        hintAr: 'من Threads API: ‏GET /me على graph.threads.net',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'threads_access_token',
        labelAr: 'توكن Threads',
        hintAr: 'Threads API له توكن منفصل من graph.threads.net — مش نفس توكن فيسبوك',
        placeholder: 'TH…',
        secret: true,
        required: true,
      },
    ],
  },
  tiktok: {
    id: 'tiktok',
    labelAr: 'تيك توك',
    brandColor: '#010101',
    docsUrl: 'https://developers.tiktok.com/doc/content-posting-api-get-started',
    descriptionAr:
      'سجّل الدخول من الداشبورد لنشر الفيديوهات عبر Content Posting API — نبدأ برفع كمسودة، ونترقّى لنشر عام تلقائي بعد اعتماد التطبيق (App Audit).',
    hasInsights: false,
    fields: [
      {
        vaultKey: 'tiktok_client_key',
        labelAr: 'مفتاح العميل (Client Key)',
        hintAr:
          'developers.tiktok.com → Manage apps → تطبيقك → Client Key. أضِف منتجَي Login Kit و Content Posting API بصلاحيات video.upload + video.publish + user.info.basic.',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'tiktok_client_secret',
        labelAr: 'سر العميل (Client Secret)',
        hintAr:
          'نفس صفحة التطبيق → Client Secret. اضبط Redirect URI على: https://dashboard.uwumat9.com/auth/tiktok/callback (وللتجربة محليًا: http://localhost:3000/auth/tiktok/callback) — بعد الحفظ اضغط «تسجيل الدخول بتيك توك» والتوكن بيتخزّن مشفّرًا تلقائيًا.',
        secret: true,
        required: true,
      },
    ],
  },
  snapchat: {
    id: 'snapchat',
    labelAr: 'سناب شات',
    brandColor: '#FFFC00',
    docsUrl: 'https://developers.snap.com/api/marketing-api/Public-Profile-API/Overview',
    descriptionAr:
      'سجّل الدخول من الداشبورد لنشر الفيديوهات كـ Spotlight/Story على الـ Public Profile عبر Public Profile API — الوصول للـ API مفتوح، والنشر متاح بمجرد وجود Public Profile.',
    hasInsights: false,
    fields: [
      {
        vaultKey: 'snapchat_client_id',
        labelAr: 'معرّف العميل (OAuth2 Client ID)',
        hintAr:
          'Snapchat Business Manager → Business Details → إعداد OAuth app (تطبيق مطوّر) → OAuth2 Client ID. فعّل صلاحية snapchat-marketing-api.',
        secret: false,
        required: true,
      },
      {
        vaultKey: 'snapchat_client_secret',
        labelAr: 'سر العميل (OAuth2 Client Secret)',
        hintAr:
          'نفس صفحة الـ OAuth app → Client Secret. اضبط Redirect URI على: https://dashboard.uwumat9.com/auth/snapchat/callback (وللتجربة محليًا: http://localhost:3000/auth/snapchat/callback) — بعد الحفظ اضغط «تسجيل الدخول بسناب شات» والتوكن بيتخزّن مشفّرًا تلقائيًا.',
        secret: true,
        required: true,
      },
    ],
  },
} satisfies Record<PlatformId, RegistryMeta>
