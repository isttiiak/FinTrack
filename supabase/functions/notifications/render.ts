// Turns a summary into an email. Tables and inline styles, because mail apps
// ignore most CSS. Light colours: many apps restyle dark emails badly.
import { escapeHtml as e } from './format.ts'
import type { Bar, Row, Section, Summary } from './summary.ts'

const GREEN = '#2f7d5b'
const RED = '#b04a44'
const INK = '#1c2620'
const SOFT = '#5d6b62'
const LINE = '#e3e9e5'
const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"

const row = (r: Row) => `<tr>
<td style="padding:7px 0;border-bottom:1px solid ${LINE};color:${INK};font-size:14px">${e(r.label)}</td>
<td align="right" style="padding:7px 0 7px 12px;border-bottom:1px solid ${LINE};font-size:14px;font-weight:600;color:${r.tone === 'bad' ? RED : r.tone === 'good' ? GREEN : INK}">${e(r.value ?? '')}${
  r.note ? `<br><span style="font-size:12px;font-weight:400;color:${SOFT}">${e(r.note)}</span>` : ''}</td></tr>`

// A bar is a coloured cell next to an empty one: images are often blocked
function bar(b: Bar): string {
  const pct = Math.min(100, Math.max(1, b.pct))
  const rest = pct < 100 ? `<td style="background:${LINE};font-size:0;line-height:0" height="6">&nbsp;</td>` : ''
  return `<tr><td style="padding:6px 0 3px;color:${INK};font-size:14px">${e(b.label)}</td>
<td align="right" style="padding:6px 0 3px 12px;color:${SOFT};font-size:13px">${e(b.value ?? '')}</td></tr>
<tr><td colspan="2" style="padding:0 0 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="${pct}%" height="6" style="background:${GREEN};font-size:0;line-height:0">&nbsp;</td>${rest}</tr></table></td></tr>`
}

function section(s: Section): string {
  const table = [...(s.rows ?? []).map(row), ...(s.bars ?? []).map(bar)].join('')
  const notes = (s.notes ?? []).map((n) => `<p style="margin:8px 0 0;font-size:14px;line-height:1.5;color:${SOFT}">${e(n)}</p>`).join('')
  // "Over the limit:" introduces the rows; other notes follow them
  const notesFirst = !!s.rows?.length && !!s.notes?.some((n) => n.endsWith(':'))
  const body = table && `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px">${table}</table>`
  return `<tr><td style="padding:20px 24px 0"><h2 style="margin:0;font-size:15px;color:${INK}">${e(s.title)}</h2>${notesFirst ? notes + body : body + notes}</td></tr>`
}

/** Logo and name, as in supabase/templates. The name is text, so it is still
 *  there when images are blocked. */
export function brandHeader(appUrl: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td><img src="${e(appUrl)}/pwa-192.png" width="36" height="36" alt="" style="display:block;border-radius:9px"></td>
<td style="padding-left:10px;font-size:18px;font-weight:700;color:${INK}">Pencekeep</td></tr></table>`
}

export function renderHtml(summary: Summary, appUrl: string): string {
  const url = e(appUrl)
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${e(summary.subject)}</title></head>
<body style="margin:0;background:#f2f5f3;${FONT}">
<div style="display:none;max-height:0;overflow:hidden">${e(summary.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f3"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid ${LINE};border-radius:14px">
<tr><td style="padding:22px 24px 0;border-top:4px solid ${GREEN};border-radius:14px 14px 0 0">
${brandHeader(appUrl)}
<h1 style="margin:18px 0 0;font-size:24px;line-height:1.25;color:${INK}">${e(summary.title)}</h1>
<p style="margin:4px 0 0;font-size:14px;color:${SOFT}">${e(summary.subtitle)}</p></td></tr>
${summary.sections.map(section).join('\n')}
<tr><td style="padding:24px"><a href="${url}/analytics" style="display:inline-block;background:${GREEN};color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:9px">Open Pencekeep</a>
<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:${SOFT}">Want a different analysis? <a href="${url}/advisor" style="color:${GREEN}">Ask the AI Advisor</a> in the app.</p></td></tr>
</table>
<p style="max-width:520px;margin:14px auto 0;font-size:12px;line-height:1.6;color:${SOFT}">From your own entries in Pencekeep. <a href="${url}/settings#emails" style="color:${SOFT}">Turn off this email or hide amounts</a></p>
</td></tr></table></body></html>`
}

export function renderText(summary: Summary, appUrl: string): string {
  const lines = [summary.title, summary.subtitle]
  for (const s of summary.sections) {
    lines.push('', s.title)
    for (const r of s.rows ?? []) lines.push(`- ${r.label}${r.value ? `: ${r.value}` : ''}${r.note ? ` (${r.note})` : ''}`)
    for (const b of s.bars ?? []) lines.push(`- ${b.label}${b.value ? `: ${b.value}` : ''}`)
    lines.push(...(s.notes ?? []))
  }
  lines.push('', `Want a different analysis? Ask the AI Advisor: ${appUrl}/advisor`, '', `Turn off this email or hide amounts: ${appUrl}/settings#emails`)
  return lines.join('\n')
}
