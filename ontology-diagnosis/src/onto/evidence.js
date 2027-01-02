'use strict';
/* 증거상태: FDE v6 증거상태 분류표의 7종을 채택. 상태는 "이 사실을 판단에 어떻게 쓸 수 있는가"를 정한다.
   강도 상한(chainCap)은 제가 정한 초안 규칙이며, 실사례로 조정해야 합니다. */
const STATUS = {
  OBSERVED: { ko: '관측', use: '근거 위치·확인자·확인일이 있으면 판단 입력' },
  PLANNED: { ko: '계획', use: '완료 실적으로 사용 금지' },
  ASSUMED: { ko: '가정', use: '시나리오·민감도 비교에만 사용, 가정이 바뀌면 재계산' },
  SIMULATED: { ko: '가상시험', use: '현장 실적·효과 증거로 사용 금지' },
  UNVERIFIED: { ko: '미확인', use: '확대 적용과 확정 판단 보류' },
  APPROVED: { ko: '승인', use: '승인 범위·유효기간 밖으로 확대 금지' },
  SUPERSEDED: { ko: '대체됨', use: '이력 보존만, 현행 판단에 직접 사용 금지' },
};
const CODES = Object.keys(STATUS);
const isStatus = (s) => CODES.includes(s);

/** 사실 1건이 판단의 "근거"로 쓰일 수 있는가. class: fact(확정 판단 입력) / scenario(가정 비교용) / blocked(쓸 수 없음) */
function basisClass(f) {
  const s = f.status;
  if (!isStatus(s)) return { class: 'blocked', reason: `알 수 없는 증거상태 "${s}"` };
  if (s === 'OBSERVED') {
    const miss = ['source', 'confirmedBy', 'confirmedAt'].filter((k) => !f[k]);
    return miss.length ? { class: 'blocked', reason: `관측에는 근거 위치·확인자·확인일이 필요합니다(없음: ${miss.join(', ')}). 확인 전에는 미확인으로 다루세요.` } : { class: 'fact', reason: '' };
  }
  if (s === 'APPROVED') {
    const miss = ['approver', 'scope'].filter((k) => !f[k]);
    return miss.length ? { class: 'blocked', reason: `승인에는 승인자와 범위가 필요합니다(없음: ${miss.join(', ')}).` } : { class: 'fact', reason: '' };
  }
  if (s === 'ASSUMED') return { class: 'scenario', reason: '가정은 확정 근거가 아닙니다' };
  return { class: 'blocked', reason: `${STATUS[s].ko}: ${STATUS[s].use}` };
}

/** 근거 사슬의 증거상태 목록 → 가설 강도 상한. 가장 약한 고리가 상한을 정한다. */
function chainCap(facts) {
  if (!facts.length) return { cap: '약', confirmed: false, reasons: ['근거가 없습니다'] };
  const reasons = [];
  let cap = '강';
  const lower = (to) => { const o = { 강: 3, 중: 2, 약: 1 }; if (o[to] < o[cap]) cap = to; };
  let confirmed = true;
  for (const f of facts) {
    const b = basisClass(f);
    if (b.class === 'fact') continue;
    confirmed = false;
    if (f.status === 'ASSUMED' || f.status === 'UNVERIFIED') { lower('중'); reasons.push(`${f.label || f.id}: ${STATUS[f.status]?.ko || f.status}`); }
    else { lower('약'); reasons.push(`${f.label || f.id}: ${b.reason}`); }
  }
  return { cap, confirmed, reasons };
}
module.exports = { STATUS, CODES, isStatus, basisClass, chainCap };
