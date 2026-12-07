import {useEffect, useState} from 'react';
import {request} from '../hooks/api';
import type {OriginalReport} from '../types/domain';
import {isOutputLanguage, isRegion, languageNames, regions, translationTargets, type LanguagePreference, type ReportTranslations} from '../domains/reporting/regions';

export function TranslationFields({value, onChange, disabled, bulk}: {
  value: LanguagePreference; onChange: (next: LanguagePreference) => void; disabled: boolean; bulk: boolean;
}) {
  const defaultLanguage = value.region ? languageNames[regions[value.region].language] : null;
  return <fieldset className="translation-fields" disabled={disabled}>
    <legend>Report translations</legend>
    <p>English and Hindi are included. {bulk ? 'These language settings apply to every message in this batch.' : 'Choose the regional reading language for this report.'}</p>
    <div className="field-grid">
      <label className="field-label">State or union territory for translation
        <select className="select-input" value={value.region ?? ''} onChange={event => {
          const code = event.target.value;
          onChange({region: isRegion(code) ? code : null, regionalLanguage: null});
        }}><option value="">Use reported state if known</option>{Object.entries(regions).map(([code, region]) =>
          <option key={code} value={code}>{region.name}</option>)}</select>
      </label>
      <label className="field-label">Regional reading language
        <select className="select-input" value={value.regionalLanguage ?? ''} onChange={event => {
          const code = event.target.value;
          onChange({...value, regionalLanguage: isOutputLanguage(code) ? code : null});
        }}><option value="">{defaultLanguage ? 'State default · ' + defaultLanguage : 'Use state default'}</option>
          {Object.entries(languageNames).sort((a,b) => a[1].localeCompare(b[1])).map(([code, name]) =>
            <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
    </div>
  </fieldset>;
}

export function ReportLanguageViews({report, demo}: {report: OriginalReport; demo: boolean}) {
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<ReportTranslations | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const pending = ['queued', 'processing'].includes(report.processingStatus);
  useEffect(() => {
    if (demo || !open || pending) return;
    const controller = new AbortController();
    setRemote(undefined);
    setFailed(false);
    void request<{translations: ReportTranslations | null}>('/api/reports/' + encodeURIComponent(report.id) + '/translations',
      {signal: controller.signal}).then(data => {
        if (!controller.signal.aborted) setRemote(data.translations);
      }).catch(() => {if (!controller.signal.aborted) setFailed(true);});
    return () => controller.abort();
  }, [demo, open, pending, report.id, retry]);
  const bundle = demo ? report.translations : pending ? null : remote;
  const {region, regionalLanguage, targets} = translationTargets(bundle ?? report, report.reportedLocation);
  return <details className="report-translations" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Read translations <span>{targets.map(code => languageNames[code]).join(' · ')}</span></summary>
    <p>{bundle?.provenance === 'fixture' ? 'Example translations for this synthetic report.' :
      'Machine translations of report text and available transcripts. Check meaning against the original before acting.'}</p>
    {failed && !pending && <p role="alert">Could not load translations. <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></p>}
    {targets.map(code => <div className="translation-row" key={code}>
      <strong>{languageNames[code]}{regionalLanguage === code && <small> · {region ? regions[region].name : 'Regional language'}</small>}</strong>
      {bundle?.texts?.[code] ? <blockquote className="source-block" lang={code} dir="auto">{bundle.texts[code]}</blockquote> :
        <p>{pending ? 'Awaiting processing.' : !demo && remote === undefined && !failed ? 'Loading…' : 'Translation unavailable. A human language reviewer is needed.'}</p>}
    </div>)}
    {!regionalLanguage && <p>Regional language unknown. No state or reading language was established.</p>}
  </details>;
}
