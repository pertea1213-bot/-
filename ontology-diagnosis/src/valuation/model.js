'use strict';
/*
 * 가치평가 계산 핵심. 기본값(할인율·로열티율 등)을 일절 두지 않는다: 모든 입력은 사용자 가정이며
 * 출처가 없으면 "근거 미제출"로 기록된다. 결과는 단일 값이 아니라 비관/기준/낙관 범위다.
 */
const SC = ['비관', '기준', '낙관'];
const DAY = 86400000;

/** { value, source, evidence } 래퍼를 풀고 가정 등록부에 기록한다. 래퍼 없이 값만 주면 출처 없음으로 기록. */
function A(raw, label, reg) {
  if (raw === undefined || raw === null) return undefined;
  let value = raw, source = '', evidence = '';
  if (typeof raw === 'object' && !Array.isArray(raw) && 'value' in raw) { value = raw.value; source = String(raw.source || ''); evidence = String(raw.evidence || ''); }
  if (value === undefined || value === null) return undefined;
  reg.push({ label, value, source, evidence });
  return value;
}

function triple(v, label, errs) {
  if (typeof v === 'number' && Number.isFinite(v)) return { 비관: v, 기준: v, 낙관: v, _scalar: true };
  if (v && SC.every((k) => Number.isFinite(v[k]))) return v;
  errs.push(`${label}: 비관/기준/낙관 값이 모두 필요합니다 (예: {"비관":0.14,"기준":0.12,"낙관":0.10}).`);
  return null;
}

/** 현금흐름 현재가치. midYear면 기중 발생 가정(t-0.5). */
function pv(cfs, r, mid = false) {
  return cfs.reduce((a, cf, i) => a + cf / Math.pow(1 + r, i + 1 - (mid ? 0.5 : 0)), 0);
}

function dcf(fcf, r, g, mid = false) {
  if (!(r > g)) return null;
  const n = fcf.length;
  const pvFcf = pv(fcf, r, mid);
  const tv = (fcf[n - 1] * (1 + g)) / (r - g);
  const pvTv = tv / Math.pow(1 + r, n - (mid ? 0.5 : 0));
  const ev = pvFcf + pvTv;
  return { pvFcf, pvTv, ev, tvShare: ev > 0 ? pvTv / ev : null };
}

/** 로열티 면제법. 법적 만료·경제적 수명 중 짧은 쪽까지, 세후 로열티 절감액의 현재가치. */
function ipLife(ip, valDate) {
  const exp = Date.parse(ip.expiry);
  let L = Number.isFinite(exp) ? Math.max(0, (exp - valDate) / (365.25 * DAY)) : NaN;
  if (Number.isFinite(ip.economicLifeYears)) L = Math.min(L, ip.economicLifeYears);
  return L;
}

function ipValue(ip, s, valDate, { royaltyMult = 1, discountShift = 0, mid = false } = {}) {
  const L = ipLife(ip, valDate);
  if (!(L > 0)) return { value: 0, life: Math.max(0, L || 0), expired: true };
  const full = Math.floor(L + 0.01);
  let frac = L - full; if (frac < 0.01) frac = 0;
  const need = full + (frac > 0 ? 1 : 0);
  const rev = ip.revenue[s];
  if (rev.length < need) return { error: `${ip.name}: 남은 수명 ${L.toFixed(1)}년에 필요한 ${need}년치 귀속 매출이 없습니다 (${rev.length}년치 입력됨).` };
  const r = ip.discountRate[s] + discountShift, roy = ip.royaltyRate[s] * royaltyMult, tax = ip.taxRate;
  let v = 0;
  for (let i = 0; i < need; i++) {
    const w = i < full ? 1 : frac;
    v += (w * rev[i] * roy * (1 - tax)) / Math.pow(1 + r, i + 1 - (mid ? 0.5 : 0));
  }
  return { value: v * (ip.status === '출원' ? ip.probabilityOfGrant : 1), life: L, need };
}

module.exports = { SC, A, triple, pv, dcf, ipLife, ipValue };
