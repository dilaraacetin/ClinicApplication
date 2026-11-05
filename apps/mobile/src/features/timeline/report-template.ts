/**
 * The printed patient report (docs/03-TIMELINE-PDF.md § 4).
 *
 * Produced on the device with expo-print and shared through the system sheet —
 * the file never reaches a server, which keeps a patient's whole history off
 * the network.
 *
 * Three rules are load-bearing:
 *  - When financials are off, no amount appears anywhere. A report going to a
 *    doctor should not carry the patient's debt.
 *  - Every page carries the sensitive-data notice, the date, who produced it
 *    and the report number.
 *  - Everything drawn here comes from recorded data. The report never infers a
 *    clinical judgement the notes do not state.
 */
import type { MeasurementKind } from './api';

export type ReportOptions = {
  includeSessionNotes: boolean;
  includeMeasurements: boolean;
  includeAssessment: boolean;
  includeFinancials: boolean;
  /** null means the whole history. */
  from: Date | null;
  to: Date | null;
};

export type ReportSession = {
  date: string;
  sessionNumber: number;
  therapistName: string;
  roomLabel: string | null;
  isSubstitute: boolean;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
};

export type ReportPackage = {
  name: string;
  purchasedAt: string;
  totalSessions: number;
  usedSessions: number;
  price: number;
  balanceDue: number;
  status: string;
};

export type ReportMeasurement = {
  measuredAt: string;
  kind: MeasurementKind;
  value: number;
  unit: string;
};

export type ReportData = {
  clinic: { name: string; address: string | null; phone: string | null };
  /**
   * `2026-0184-R07`, handed back by log_patient_export — null only if the
   * report is built outside that path (the render check does this).
   */
  reportNo: string | null;
  patient: {
    fullName: string;
    birthDate: string | null;
    gender: 'female' | 'male' | 'other' | null;
    /** `2026-0184` */
    patientNo: string;
    registeredAt: string;
    diagnosis: string | null;
    therapistName: string | null;
    /** Where this patient is usually seen, e.g. `K1 · S2`. */
    roomLabel: string | null;
  };
  assessment: Record<string, unknown> | null;
  measurements: ReportMeasurement[];
  sessions: ReportSession[];
  packages: ReportPackage[];
  /** Progress against the purchased programme, for the summary card. */
  sessionsUsed: number;
  sessionsTotal: number;
  generatedBy: string;
  generatedAt: Date;
};

const columnHeadings: Record<MeasurementKind, string> = {
  weight: 'KİLO',
  height: 'BOY',
  pain_score: 'AĞRI (VAS)',
  lumbar_flexion: 'LOMBER FLEKSİYON',
};

const cardHeadings: Record<MeasurementKind, string> = {
  weight: 'KİLO',
  height: 'BOY',
  pain_score: 'AĞRI (VAS)',
  lumbar_flexion: 'LOMBER FLEKSİYON',
};

const changeLabels: Record<MeasurementKind, string> = {
  weight: 'kilo',
  height: 'boy',
  pain_score: 'ağrı',
  lumbar_flexion: 'lomber fleksiyon',
};

const valueSuffix: Record<MeasurementKind, string> = {
  weight: ' kg',
  height: ' cm',
  pain_score: '',
  lumbar_flexion: '°',
};

const changeSuffix: Record<MeasurementKind, string> = {
  weight: ' kg',
  height: ' cm',
  pain_score: ' puan',
  lumbar_flexion: '°',
};

const genderLabels: Record<'female' | 'male' | 'other', string> = {
  female: 'Kadın',
  male: 'Erkek',
  other: 'Belirtilmemiş',
};

const KIND_ORDER: MeasurementKind[] = ['weight', 'height', 'pain_score', 'lumbar_flexion'];

/** The two series the design plots; the rest stay in the table. */
const CHART_KINDS: MeasurementKind[] = ['weight', 'pain_score'];

const MINUS = '−';

function formatNumber(value: number): string {
  return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(value);
}

/** `24.09.2026` — the printed report uses the short numeric form throughout. */
function formatShortDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

/** `01.09` — for the chart axis, where the year is already in the caption. */
function formatDayMonth(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit' }).format(date);
}

function formatDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}

/** User text goes into HTML, so it is escaped rather than trusted. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One kind's readings, oldest first — the shape every summary here wants. */
function series(rows: ReportMeasurement[], kind: MeasurementKind): ReportMeasurement[] {
  return rows
    .filter((row) => row.kind === kind)
    .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt));
}

function signed(delta: number, suffix: string): string {
  const sign = delta > 0 ? '+' : MINUS;
  return `${sign}${formatNumber(Math.abs(delta))}${suffix}`;
}

/** A day's readings on one row, one column per kind — a clinician reads across. */
function pivotMeasurements(rows: ReportMeasurement[]): {
  kinds: MeasurementKind[];
  days: { date: string; values: Partial<Record<MeasurementKind, number>> }[];
} {
  const kinds = KIND_ORDER.filter((kind) => rows.some((row) => row.kind === kind));
  const byDay = new Map<string, Partial<Record<MeasurementKind, number>>>();

  for (const row of rows) {
    const day = row.measuredAt.slice(0, 10);
    const entry = byDay.get(day) ?? {};
    entry[row.kind] = row.value;
    byDay.set(day, entry);
  }

  const days = [...byDay.entries()]
    .map(([date, values]) => ({ date, values }))
    // Newest first, as the design shows.
    .sort((a, b) => b.date.localeCompare(a.date));

  return { kinds, days };
}

/** "kilo −2,9 kg · ağrı −4 puan" — first reading against the latest, per kind. */
function changeSummary(rows: ReportMeasurement[]): string {
  const parts: string[] = [];

  for (const kind of KIND_ORDER) {
    const ofKind = series(rows, kind);
    if (ofKind.length < 2) continue;

    const delta = ofKind[ofKind.length - 1]!.value - ofKind[0]!.value;
    if (delta === 0) continue;

    parts.push(`${changeLabels[kind]} ${signed(delta, changeSuffix[kind])}`);
  }

  return parts.join(' · ');
}

const assessmentLabels: Record<string, string> = {
  sikayet_suresi: 'Şikâyet süresi',
  agri_duzeyi: 'Ağrı düzeyi (0–10)',
  agri_bolgesi: 'Ağrı bölgesi',
  gecmis_tedavi: 'Geçmiş tedavi',
  meslek: 'Meslek',
  hedef: 'Hedef',
};

function section(title: string, body: string): string {
  if (!body.trim()) return '';
  return `<section><h2>${escapeHtml(title)}</h2>${body}</section>`;
}

/**
 * One summary card: first reading, latest reading and the difference.
 *
 * Only pain is coloured. A falling VAS is unambiguously an improvement, while
 * a falling weight may be the goal or may be a warning sign — the report does
 * not guess, so every other delta stays in plain ink.
 */
function trendCard(kind: MeasurementKind, rows: ReportMeasurement[]): string {
  const ofKind = series(rows, kind);
  const first = ofKind[0];
  const last = ofKind[ofKind.length - 1];
  if (!first || !last) return '';

  const suffix = valueSuffix[kind];
  const delta = last.value - first.value;
  const tone = kind !== 'pain_score' || delta === 0 ? 'flat' : delta < 0 ? 'better' : 'worse';

  return `
    <div class="stat">
      <div class="stat-key">${escapeHtml(cardHeadings[kind])}</div>
      <div class="stat-value">
        ${formatNumber(first.value)}${escapeHtml(suffix)}
        <span class="arrow">&rarr;</span>
        <strong>${formatNumber(last.value)}${escapeHtml(suffix)}</strong>
        ${delta === 0 ? '' : `<span class="delta ${tone}">${signed(delta, escapeHtml(changeSuffix[kind]))}</span>`}
      </div>
      <div class="stat-meta">
        ${ofKind.length === 1 ? 'Tek ölçüm' : `${ofKind.length} ölçüm`} &middot;
        ${escapeHtml(formatDayMonth(first.measuredAt))} – ${escapeHtml(formatDayMonth(last.measuredAt))}
      </div>
    </div>`;
}

function sessionCard(used: number, total: number): string {
  if (total <= 0) return '';
  const percent = Math.min(100, Math.round((used / total) * 100));

  return `
    <div class="stat">
      <div class="stat-key">SEANS</div>
      <div class="stat-value"><strong>${used}</strong> / ${total} tamamlandı</div>
      <div class="bar"><span style="width:${percent}%"></span></div>
      <div class="stat-meta">${percent}% &middot; ${Math.max(0, total - used)} seans kaldı</div>
    </div>`;
}

/**
 * A sparkline as inline SVG.
 *
 * expo-print cannot run scripts and no chart library would survive the trip to
 * a PDF, so the path is computed here and written as static geometry. Weight is
 * drawn solid and pain dashed, so the two read apart in a black-and-white
 * printout as well as in colour.
 */
function sparkline(kind: MeasurementKind, rows: ReportMeasurement[]): string {
  const ofKind = series(rows, kind);
  if (ofKind.length < 2) return '';

  const width = 240;
  const height = 74;
  const padX = 4;
  const padY = 10;

  const values = ofKind.map((row) => row.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // A flat series would divide by zero; drawing it down the middle is honest.
  const span = max - min || 1;

  const points = ofKind.map((row, index) => {
    const x = padX + (index / (ofKind.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (row.value - min) / span) * (height - padY * 2);
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  });

  const line = points.map((p) => `${p.x},${p.y}`).join(' ');
  const dashed = kind === 'pain_score';
  const first = ofKind[0]!;
  const last = ofKind[ofKind.length - 1]!;

  return `
    <figure class="chart">
      <figcaption class="chart-title">${escapeHtml(columnHeadings[kind])}</figcaption>
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}"
           preserveAspectRatio="none" role="img"
           aria-label="${escapeHtml(columnHeadings[kind])} seyri">
        <polyline points="${line}" fill="none" stroke="#2A9D8F" stroke-width="2"
                  stroke-linejoin="round" stroke-linecap="round"
                  ${dashed ? 'stroke-dasharray="6 4"' : ''} />
        ${points.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="2.6" fill="#2A9D8F" />`).join('')}
      </svg>
      <div class="chart-axis">
        <span>${escapeHtml(formatDayMonth(first.measuredAt))} &middot; ${formatNumber(first.value)}${escapeHtml(valueSuffix[kind])}</span>
        <span>${escapeHtml(formatDayMonth(last.measuredAt))} &middot; ${formatNumber(last.value)}${escapeHtml(valueSuffix[kind])}</span>
      </div>
    </figure>`;
}

export function buildReportHtml(data: ReportData, options: ReportOptions): string {
  const { patient, clinic } = data;

  const age = patient.birthDate
    ? Math.floor((Date.now() - new Date(patient.birthDate).getTime()) / 31_557_600_000)
    : null;

  const personLine = [
    patient.birthDate ? formatShortDate(patient.birthDate) : null,
    age !== null ? `${age} yaş` : null,
    patient.gender ? genderLabels[patient.gender] : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const programme =
    data.packages[0]?.name ?? (data.sessions.length > 0 ? `${data.sessions.length} seans` : '—');

  const identity = `
    <section class="identity">
      <div class="identity-main">
        <div class="patient-name">${escapeHtml(patient.fullName)}</div>
        ${personLine ? `<div class="patient-line">${escapeHtml(personLine)}</div>` : ''}
        <div class="patient-ids">
          Hasta no ${escapeHtml(patient.patientNo)} &middot;
          Kayıt ${escapeHtml(formatShortDate(patient.registeredAt))}
        </div>
      </div>
      <div class="identity-grid">
        ${identityCell('TANI', patient.diagnosis ? escapeHtml(patient.diagnosis) : '—')}
        ${identityCell(
          'SORUMLU TERAPİST',
          patient.therapistName ? escapeHtml(patient.therapistName) : '—',
        )}
        ${identityCell('PROGRAM', escapeHtml(programme))}
        ${identityCell('SEANS SALONU', patient.roomLabel ? escapeHtml(patient.roomLabel) : '—')}
      </div>
    </section>`;

  const pivot = pivotMeasurements(data.measurements);
  const change = changeSummary(data.measurements);
  const showMeasurements = options.includeMeasurements && pivot.days.length > 0;

  const stats = showMeasurements
    ? [
        trendCard('pain_score', data.measurements),
        trendCard('weight', data.measurements),
        sessionCard(data.sessionsUsed, data.sessionsTotal),
      ]
    : [sessionCard(data.sessionsUsed, data.sessionsTotal)];

  const summary = section(
    'Tedavi özeti',
    stats.some(Boolean) ? `<div class="stats">${stats.join('')}</div>` : '',
  );

  const charts = showMeasurements
    ? CHART_KINDS.map((kind) => sparkline(kind, data.measurements)).filter(Boolean)
    : [];

  const chartSection =
    charts.length > 0
      ? section(
          'Ölçüm seyri',
          `<div class="charts">${charts.join('')}</div>
           <p class="caption">Şekil 1 — Kayıtlı ölçümlerin zaman içindeki seyri. Kilo düz
            çizgiyle, ağrı kesik çizgiyle gösterilmiştir; eksenler her seri için kendi
            aralığına ölçeklenir.</p>`,
        )
      : '';

  const assessment =
    options.includeAssessment && data.assessment && Object.keys(data.assessment).length > 0
      ? section(
          'İlk değerlendirme',
          `<table class="grid kv">${Object.entries(data.assessment)
            .map(
              ([key, value]) =>
                `<tr><th>${escapeHtml(assessmentLabels[key] ?? key)}</th><td>${escapeHtml(String(value))}</td></tr>`,
            )
            .join('')}</table>`,
        )
      : '';

  // The change column tracks one kind — a single column cannot speak for four —
  // so the heading names which one.
  const deltaKind = pivot.kinds.includes('weight') ? 'weight' : pivot.kinds[0];
  const deltaByDay = new Map<string, number | null>();
  if (deltaKind) {
    const ofKind = series(data.measurements, deltaKind);
    ofKind.forEach((row, index) => {
      const previous = ofKind[index - 1];
      deltaByDay.set(row.measuredAt.slice(0, 10), previous ? row.value - previous.value : null);
    });
  }

  const measurements = showMeasurements
    ? section(
        'Ölçümler',
        `<table class="grid measurements">
           <tr>
             <th>TARİH</th>
             ${pivot.kinds.map((kind) => `<th class="num">${escapeHtml(columnHeadings[kind])}</th>`).join('')}
             ${deltaKind ? `<th class="num">DEĞİŞİM (${escapeHtml(columnHeadings[deltaKind])})</th>` : ''}
           </tr>
           ${pivot.days
             .map((day) => {
               const delta = deltaByDay.get(day.date);
               return `<tr>
                 <td>${formatShortDate(day.date)}</td>
                 ${pivot.kinds
                   .map((kind) => {
                     const value = day.values[kind];
                     return `<td class="num">${
                       value === undefined
                         ? '<span class="dash">—</span>'
                         : `${formatNumber(value)}${escapeHtml(valueSuffix[kind])}`
                     }</td>`;
                   })
                   .join('')}
                 ${
                   deltaKind
                     ? `<td class="num">${
                         delta === undefined
                           ? '<span class="dash">—</span>'
                           : delta === null
                             ? '<span class="dash">başlangıç</span>'
                             : signed(delta, escapeHtml(changeSuffix[deltaKind]))
                       }</td>`
                     : ''
                 }
               </tr>`;
             })
             .join('')}
         </table>
         ${change ? `<p class="caption">İlk ölçümden bugüne: ${escapeHtml(change)}.</p>` : ''}`,
      )
    : '';

  const sessions =
    options.includeSessionNotes && data.sessions.length > 0
      ? section(
          'Tedavi geçmişi',
          data.sessions
            .map(
              (s) => `
        <article class="session">
          <div class="session-when">
            <div class="session-date">${escapeHtml(formatShortDate(s.date))}</div>
            <div class="session-meta">
              Seans ${s.sessionNumber}${s.roomLabel ? ` &middot; ${escapeHtml(s.roomLabel)}` : ''}
            </div>
            <div class="session-meta">
              ${escapeHtml(s.therapistName)}${s.isSubstitute ? '<br /><span class="by">(yerine bakan)</span>' : ''}
            </div>
          </div>
          <div class="session-body">
            ${soapRow('S', s.subjective)}
            ${soapRow('O', s.objective)}
            ${soapRow('A', s.assessment)}
            ${soapRow('P', s.plan)}
            ${
              !s.subjective && !s.objective && !s.assessment && !s.plan
                ? '<p class="empty">Bu seans için not girilmemiş.</p>'
                : ''
            }
          </div>
        </article>`,
            )
            .join(''),
        )
      : '';

  // Financials are off by default and, when off, no amount is rendered at all —
  // not the price, not the balance, not even the column.
  const packages =
    data.packages.length > 0
      ? section(
          'Paket geçmişi',
          `<table class="grid">
             <tr>
               <th>PAKET</th><th>TARİH</th><th>KULLANIM</th>
               ${options.includeFinancials ? '<th class="num">TUTAR</th><th class="num">BAKİYE</th>' : ''}
             </tr>
             ${data.packages
               .map(
                 (p) => `<tr>
                   <td>${escapeHtml(p.name)}</td>
                   <td>${formatDate(p.purchasedAt)}</td>
                   <td>${p.usedSessions}/${p.totalSessions}</td>
                   ${
                     options.includeFinancials
                       ? `<td class="num">${formatCurrency(p.price)}</td><td class="num">${p.balanceDue > 0 ? formatCurrency(p.balanceDue) : '—'}</td>`
                       : ''
                   }
                 </tr>`,
               )
               .join('')}
           </table>`,
        )
      : '';

  const scope =
    options.from && options.to
      ? `${formatShortDate(options.from)} – ${formatShortDate(options.to)}`
      : 'Tüm geçmiş';

  const contact = [clinic.address, clinic.phone]
    .filter((part): part is string => Boolean(part))
    .map(escapeHtml)
    .join(' · ');

  return `<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<style>
  /* expo-print on iOS renders through WKWebView, which ignores @page margins
     and margin boxes entirely — the first build came out with text touching
     both paper edges and no footer at all. So the margins are the document's
     own padding, and the footer repeats through a <tfoot>, which both print
     engines reserve space for and reprint on every page.

     The same limitation rules out a page counter: WKWebView has no counter(page)
     in print, so the footer carries the report number instead of "Sayfa 1 / 2". */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, "Helvetica Neue", Helvetica, Arial, sans-serif;
    color: #2B2B28; font-size: 10pt; line-height: 1.45;
    margin: 0; padding: 16mm 15mm;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  table.sheet { width: 100%; border-collapse: collapse; }
  table.sheet > tbody > tr > td, table.sheet > tfoot > tr > td { padding: 0; }
  .page-footer {
    border-top: 1px solid #EAEAE5;
    margin-top: 14px; padding-top: 6px;
    display: flex; justify-content: space-between; gap: 16px;
    font-size: 7pt; color: #8A8A85; line-height: 1.35;
  }
  .page-footer .right { text-align: right; white-space: nowrap; }

  /* --- Letterhead --- */
  header {
    display: flex; justify-content: space-between; align-items: flex-start;
    border-bottom: 2px solid #2A9D8F; padding-bottom: 12px; margin-bottom: 14px;
  }
  header .brand { display: flex; gap: 10px; align-items: center; }
  .logo {
    width: 34px; height: 34px; border-radius: 9px; background: #2A9D8F;
    flex: 0 0 34px; text-align: center; line-height: 34px;
  }
  header .clinic { font-size: 15pt; font-weight: 600; line-height: 1.2; }
  header .meta { font-size: 7.5pt; color: #8A8A85; margin-top: 2px; }
  header .header-right { text-align: right; flex: 0 0 auto; padding-left: 16px; }
  header .doc-title {
    font-size: 9pt; font-weight: 700; color: #2A9D8F;
    text-transform: uppercase; letter-spacing: 1.2px;
  }

  /* --- Identity --- */
  .identity {
    page-break-inside: avoid;
    display: flex; gap: 24px; align-items: flex-start;
    background: #F7F7F4; border: 1px solid #EAEAE5; border-left: 3px solid #2A9D8F;
    border-radius: 6px; padding: 12px 16px;
  }
  .identity-main { flex: 0 0 38%; }
  .patient-name { font-size: 14pt; font-weight: 600; line-height: 1.2; }
  .patient-line { font-size: 9pt; margin-top: 3px; }
  .patient-ids { font-size: 7.5pt; color: #8A8A85; margin-top: 4px; }
  .identity-grid { flex: 1; display: flex; flex-wrap: wrap; gap: 10px 20px; }
  .identity-grid .cell { flex: 1 1 42%; min-width: 120px; }
  .key { font-size: 7pt; color: #8A8A85; letter-spacing: .6px; text-transform: uppercase; }
  .val { font-size: 9.5pt; font-weight: 600; margin-top: 1px; }

  /* --- Summary cards --- */
  .stats { display: flex; gap: 10px; page-break-inside: avoid; }
  .stat {
    flex: 1; border: 1px solid #EAEAE5; border-radius: 6px; padding: 9px 11px;
  }
  .stat-key { font-size: 7pt; color: #8A8A85; letter-spacing: .6px; }
  .stat-value { font-size: 11pt; margin-top: 3px; color: #8A8A85; }
  .stat-value strong { color: #2B2B28; font-weight: 700; }
  .stat-value .arrow { color: #B8B8B2; margin: 0 2px; }
  .delta { font-size: 8.5pt; font-weight: 600; margin-left: 4px; }
  .delta.better { color: #2A9D8F; }
  .delta.worse { color: #E76F51; }
  .delta.flat { color: #8A8A85; }
  .stat-meta { font-size: 7pt; color: #8A8A85; margin-top: 4px; }
  .bar {
    height: 4px; border-radius: 2px; background: #EAEAE5;
    margin-top: 6px; overflow: hidden;
  }
  .bar span { display: block; height: 4px; background: #2A9D8F; }

  /* --- Charts --- */
  .charts { display: flex; gap: 14px; page-break-inside: avoid; }
  .chart { flex: 1; margin: 0; border: 1px solid #EAEAE5; border-radius: 6px; padding: 8px 10px; }
  .chart-title { font-size: 7pt; color: #8A8A85; letter-spacing: .6px; margin-bottom: 2px; }
  .chart-axis {
    display: flex; justify-content: space-between;
    font-size: 7pt; color: #8A8A85; margin-top: 2px;
  }
  .caption { font-size: 7.5pt; color: #8A8A85; margin: 7px 0 0; line-height: 1.4; }

  /* --- Sections and tables --- */
  h2 {
    font-size: 8pt; font-weight: 700; color: #2A9D8F;
    text-transform: uppercase; letter-spacing: 1.1px;
    margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #EAEAE5;
    /* A heading alone at the foot of a page reads as an empty section. */
    page-break-after: avoid; break-after: avoid;
  }
  table { width: 100%; border-collapse: collapse; }
  table.grid th {
    text-align: left; font-weight: 600; color: #8A8A85;
    font-size: 7.5pt; text-transform: uppercase; letter-spacing: .4px;
    padding: 4px 8px 4px 0; vertical-align: top; white-space: nowrap;
  }
  table.grid td { padding: 4px 8px 4px 0; vertical-align: top; }
  table.grid tr + tr td { border-top: 1px solid #EAEAE5; }
  table.kv th { width: 26%; padding-right: 16px; white-space: normal; }
  table.grid td.num, table.grid th.num { text-align: right; padding-right: 0; }
  table.measurements .dash { color: #8A8A85; font-weight: 400; }

  /* --- Treatment history --- */
  .session {
    display: flex; gap: 16px;
    padding: 9px 0; border-top: 1px solid #EAEAE5; page-break-inside: avoid;
  }
  .session-when { flex: 0 0 26%; }
  .session-date { font-size: 9.5pt; font-weight: 600; }
  .session-meta { font-size: 7.5pt; color: #8A8A85; margin-top: 1px; }
  .session-body { flex: 1; }
  .session .by { color: #E76F51; }
  .soap { display: flex; gap: 8px; margin-bottom: 4px; }
  .soap:last-child { margin-bottom: 0; }
  .soap .letter {
    flex: 0 0 15px; height: 15px; border-radius: 4px; background: #E6F2F0;
    color: #2A9D8F; font-size: 7.5pt; font-weight: 700; text-align: center; line-height: 15px;
  }
  .soap .text { flex: 1; }

  .empty { color: #8A8A85; font-style: italic; margin: 0; }
</style>
</head>
<body>
<table class="sheet">
  <tfoot>
    <tr><td>
      <div class="page-footer">
        <span>Bu belge özel nitelikli sağlık verisi içerir; yalnızca ilgili kişiyle paylaşılmalıdır.</span>
        <span class="right">
          ${escapeHtml(formatDateTime(data.generatedAt))} &middot; ${escapeHtml(data.generatedBy)}
          ${data.reportNo ? `<br />Rapor no ${escapeHtml(data.reportNo)}` : ''}
        </span>
      </div>
    </td></tr>
  </tfoot>
  <tbody>
    <tr><td>
  <header>
    <div class="brand">
      <div class="logo">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#FFFFFF"
             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M19 5c0 8-5.5 13-13 13 0-8 5.5-13 13-13z" />
          <path d="M6 18c4-4 7-6 10-7" />
        </svg>
      </div>
      <div>
        <div class="clinic">${escapeHtml(clinic.name)}</div>
        <div class="meta">Fizyoterapi &amp; Reformer Pilates${contact ? ` &middot; ${contact}` : ''}</div>
      </div>
    </div>
    <div class="header-right">
      <div class="doc-title">Hasta takip raporu</div>
      ${data.reportNo ? `<div class="meta">Rapor no ${escapeHtml(data.reportNo)}</div>` : ''}
      <div class="meta">Kapsam: ${escapeHtml(scope)}</div>
    </div>
  </header>

  ${identity}
  ${summary}
  ${chartSection}
  ${assessment}
  ${measurements}
  ${sessions}
  ${packages}

  ${
    !assessment && !measurements && !sessions && !packages
      ? '<p class="empty">Seçilen kapsamda raporlanacak kayıt bulunamadı.</p>'
      : ''
  }
    </td></tr>
  </tbody>
</table>
</body>
</html>`;
}

function identityCell(key: string, value: string): string {
  return `<div class="cell"><div class="key">${escapeHtml(key)}</div><div class="val">${value}</div></div>`;
}

/** The design prints the SOAP letter alone; spelling it out only crowds the line. */
function soapRow(letter: string, value: string | null): string {
  if (!value?.trim()) return '';
  return `
    <div class="soap">
      <div class="letter">${letter}</div>
      <div class="text">${escapeHtml(value)}</div>
    </div>`;
}
