'use strict';

/** Collecting, filtering, summarizing and formatting book-lint findings. */


function createFindings() {
  const list = [];
  const add = (rule, severity, filePath, message, evidence) => {
    list.push({ rule, severity, path: filePath, message, ...(evidence ? { evidence } : {}) });
  };
  return { list, add };
}


function severityOf(rule, strict) {
  if (rule.startsWith('X') && !['X004', 'X005', 'X006', 'X007'].includes(rule)) return 'warning';
  if (rule.startsWith('F002') || rule === 'M001' || rule === 'N003' || rule === 'N011') return 'warning';
  if (rule === 'N002' || rule === 'N005' || rule === 'N012') return strict ? 'error' : 'warning';
  return 'error';
}


function filterFindings(findings, { rules, allow, diff }) {
  let list = findings;
  if (rules) list = list.filter((finding) => rules.some((rule) => rule.length === 1 ? finding.rule.startsWith(rule) : finding.rule === rule));
  if (allow.size) {
    list = list.map((finding) => (allow.has(finding.rule) ? { ...finding, allowed: true, reason: allow.get(finding.rule) } : finding));
  }
  if (diff) {
    const baselineKeys = diff;
    list = list.filter((finding) => !baselineKeys.has(`${finding.rule}|${finding.path}|${finding.message}`));
  }
  return list;
}


function summarize(list) {
  const byRule = {};
  let errors = 0;
  let warnings = 0;
  let allowed = 0;
  for (const finding of list) {
    byRule[finding.rule] = (byRule[finding.rule] || 0) + 1;
    if (finding.allowed) {
      allowed += 1;
    } else if (finding.severity === 'error') {
      errors += 1;
    } else {
      warnings += 1;
    }
  }
  return { errors, warnings, allowed, by_rule: byRule };
}


function sortFindings(list) {
  return [...list].sort((a, b) => {
    if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
    if (a.path !== b.path) return a.path < b.path ? -1 : 1;
    return a.message < b.message ? -1 : a.message > b.message ? 1 : 0;
  });
}


function formatText(report) {
  const lines = [`book-lint ${report.project}`, `errors ${report.summary.errors}, warnings ${report.summary.warnings}, allowed ${report.summary.allowed}`];
  for (const finding of report.findings) {
    const tag = finding.allowed ? 'ALLOWED' : finding.severity.toUpperCase();
    lines.push(`${tag} ${finding.rule} ${finding.path} ${finding.message}`);
  }
  return `${lines.join('\n')}\n`;
}

module.exports = { createFindings, severityOf, filterFindings, summarize, sortFindings, formatText };
