export interface WeatherQuery { district: string; state: string; language?: string }

export interface WeatherNotice {
  id: string;
  eventKey: string;
  references: string[];
  issuer: string;
  issuedAt: string;
  sourceUrl: string;
}

export interface RainWarning extends WeatherNotice {
  district: string;
  state: string;
  headline: string;
  description: string;
  instruction: string;
  severity: string;
  language: string;
  effectiveAt: string;
  expiresAt: string;
}

export type RainCancellation = WeatherNotice;

export interface RainWarningResult {
  warnings: RainWarning[];
  cancellations: RainCancellation[];
  checkedAt: string;
  district: string;
  state: string;
  sourceUrl: string;
}
