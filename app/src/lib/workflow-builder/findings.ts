export type FindingCode =
  | 'malformed'
  | 'unknown-capability'
  | 'disallowed-capability'
  | 'arbitrary-code'
  | 'arbitrary-address'
  | 'bad-settings'
  /** a connection or destination that is not this organisation's, told apart from one that does not exist by nothing */
  | 'unauthorised-reference'
  | 'wrong-reference'
  | 'missing-input'
  | 'duplicate-input'
  | 'duplicate-step'
  | 'unknown-link'
  | 'type-mismatch'
  | 'cycle'
  | 'fan-out'
  | 'too-many-steps'
  | 'over-ceiling';

export type Finding = { readonly code: FindingCode; readonly step?: string };
