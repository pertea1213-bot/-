'use strict';
module.exports = {
  thresholds: {
    fanOut: 12, // 한 부모의 자식 수 상한
    depthSpread: 3, // 리프 깊이 편차 허용치
    rootRatio: 0.3, // 클래스 대비 루트 비율 상한
    definitionCoverage: 0.5, // 정의 보유율 하한
    nearDupSim: 0.85, // 유사 중복 판정 Dice 유사도
    namingDominance: 0.8, // 지배적 명명 스타일 비중 하한
    nlLowConf: 0.5, // 자연어 추출 저신뢰 기준
    nonHierLack: 0.5, // 비계층 관계가 없는 클래스 비중 상한
    maxListed: 40,
    minNodesForStats: 8,
  },
  disabled: [], // 끌 규칙 ID, 예: ["R14"]
  weights: { structure: 0.25, definition: 0.2, relations: 0.2, connectivity: 0.15, naming: 0.1, provenance: 0.1 },
  dataShare: 0.6, // 설문이 있을 때 데이터 점수 비중
};
