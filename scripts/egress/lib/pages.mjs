// Facts from the public ipinfo and Scamalytics pages, read as text lines (no account, no key).
// A label that is not found gives null, never a guess: the check then asks for a reading by hand.

const ENTITIES = { '&nbsp;': ' ', '&#160;': ' ', '&amp;': '&', '&#8217;': '’', '&rsquo;': '’', '&quot;': '"', '&#39;': "'" }

/** The visible text of an HTML page, one trimmed line per element. */
export function htmlLines(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&[#a-z0-9]+;/gi, (e) => ENTITIES[e] ?? ' ')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** The line after the first `label` whose next line is one of `values`. */
function valueAfter(lines, label, values) {
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] === label && values.includes(lines[i + 1])) return lines[i + 1]
  }
  return null
}

function yesNo(lines, label) {
  const v = valueAfter(lines, label, ['Yes', 'No'])
  return v == null ? null : v === 'Yes'
}

const PRIVACY_LABELS = ['VPN', 'Proxy', 'Tor', 'Relay', 'Hosting', 'Residential Proxy']
const AS_TYPES = ['ISP', 'Hosting', 'Business', 'Education', 'Government']

/** ipinfo.io/<ip>: the AS type and the Anonymization block (true = detected). */
export function readIpinfoPage(lines) {
  const asType = valueAfter(lines, 'AS Type', AS_TYPES)
  const start = lines.indexOf('Anonymization')
  if (start < 0) return { asType, privacy: null }
  const privacy = {}
  for (let i = start + 1; i < Math.min(lines.length - 1, start + 20); i++) {
    if (PRIVACY_LABELS.includes(lines[i]) && ['Detected', 'Not detected'].includes(lines[i + 1])) {
      privacy[lines[i]] = lines[i + 1] === 'Detected'
    }
  }
  const complete = PRIVACY_LABELS.every((k) => typeof privacy[k] === 'boolean')
  return { asType, privacy: complete ? privacy : null }
}

/** scamalytics.com/ip/<ip>: the fraud score and its Yes/No flags. */
export function readScamalyticsPage(lines) {
  const scoreLine = lines.find((l) => /^Fraud Score:\s*\d+$/.test(l))
  const code = lines.indexOf('Country Code')
  return {
    score: scoreLine ? Number(scoreLine.replace(/\D+/g, '')) : null,
    countryCode: code >= 0 && /^[A-Z]{2}$/.test(lines[code + 1] || '') ? lines[code + 1] : null,
    datacenter: yesNo(lines, 'Datacenter'),
    server: yesNo(lines, 'Server'),
    spamhaus: yesNo(lines, 'Spamhaus'),
    residentialProxy: yesNo(lines, 'Residential Proxy'),
    vpn: yesNo(lines, 'Anonymizing VPN'),
    tor: yesNo(lines, 'Tor Exit Node'),
    publicProxy: yesNo(lines, 'Public Proxy'),
    webProxy: yesNo(lines, 'Web Proxy'),
  }
}
