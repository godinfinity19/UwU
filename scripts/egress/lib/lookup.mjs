// Facts from the sources → the protocol's checks, A1 to A6, R1 to R6 and E1.
import {
  checkOrigin, checkAccessIsp, checkBlockHolder, checkRouteAge, checkReverseDns, checkGeo,
  checkSpamhaus, checkAbuseIpdb, checkIpqs, checkScamalytics, checkGreyNoise, checkIpinfoPrivacy,
  checkProxyService,
} from './rules.mjs'

/**
 * Judge one lookup. `phase` is 't0' at delivery or 'end' at the end of the window; at the end,
 * `detectedAtDelivery` says whether E1 already saw a residential-proxy service at t0.
 */
export function judge(facts, { orderedCountry, expectedAsn, manual = {}, phase = 't0', detectedAtDelivery, now = new Date() } = {}) {
  const asName = facts.bgptools?.asName || facts.ipinfo?.asName || ''
  return [
    checkOrigin({ ripe: facts.ripe, bgptools: facts.bgptools, ipinfo: facts.ipinfo, expectedAsn }),
    checkAccessIsp({
      inVpsh: facts.inVpsh,
      inDsl: facts.inDsl,
      peeringdbType: facts.peeringdbType,
      ipinfoAsType: facts.ipinfoPage?.asType,
      scamalytics: facts.scamalytics,
      abuseipdbUsage: facts.abuseipdb?.usageType,
      ipqsConnection: facts.ipqs?.connection_type,
    }),
    checkBlockHolder({ whois: facts.whois, asName, now }),
    checkRouteAge(facts.route || {}),
    checkReverseDns({ names: facts.reverseNames, asName }),
    checkGeo({
      ordered: orderedCountry,
      countries: {
        ipinfo: facts.ipinfo?.country,
        Scamalytics: facts.scamalytics?.countryCode,
        AbuseIPDB: facts.abuseipdb?.countryCode,
        IPQS: facts.ipqs?.country_code,
      },
    }),
    checkSpamhaus({ manual: manual.spamhaus, scamalyticsSaysListed: facts.scamalytics?.spamhaus === true }),
    checkAbuseIpdb(facts.abuseipdb, now),
    checkIpqs(facts.ipqs, manual.ipqsPage),
    checkScamalytics(facts.scamalytics),
    checkGreyNoise(facts.greyNoise),
    checkIpinfoPrivacy(facts.ipinfoPage),
    checkProxyService({
      phase,
      ipinfoResProxy: facts.ipinfoPage?.privacy?.['Residential Proxy'] === true,
      scamalyticsResProxy: facts.scamalytics?.residentialProxy === true,
      atDelivery: detectedAtDelivery,
    }),
  ]
}

/** Did E1 see a residential-proxy service in this lookup? */
export function sawProxyService(checks) {
  return checks.some((c) => c.id.startsWith('E1') && c.verdict !== 'PASS')
}
