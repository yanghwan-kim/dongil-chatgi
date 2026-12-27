/*!
 * 돈길찾기 사주 계산 엔진 v0.1 (MVP)
 *
 * 1) 만세력: 사주 원국(연·월·일·시주), 대운, 세운 계산
 *    - 음력 → 양력: korean-lunar-calendar (한국천문연구원 기준, 1000~2050년)
 *    - 24절기 시각: lunar-javascript (중국 표준시 UTC+8 기준 → 한국 표준시로 +1시간 보정)
 *    - 일주: 율리우스 적일 기반 60갑자 계산 (2000-01-01 = 무오일 기준)
 *    - 시주: 시두법 (일간 기준)
 * 2) 재물운 분석: 「돈길찾기_재물운_해석규칙표_초안.md」 v0.1의 규칙을 그대로 구현
 *
 * ⚠️ 규칙표의 가중치·경계값은 전문가 검토 전 임시값입니다. 값은 RULES 객체에 모아 두었습니다.
 *
 * 사용법 (브라우저): lunar.js, korean-lunar-calendar.min.js 다음에 이 파일을 불러온 뒤
 *   const r = DonGilSaju.calculate({ year:1990, month:1, day:1, calendar:'solar', hour:'o', gender:'M' });
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.DonGilSaju = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  /* =========================================================
   * 0. 설정 (전문가 검토 대상)
   * ========================================================= */
  var CONFIG = {
    // 자시 처리: 'next-day' = 23:30 이후(야자시)는 다음 날 일주로 계산 (통자시 방식)
    //            'same-day' = 자정 전까지는 당일 일주 유지 (야자시 방식)
    JASI_MODE: 'next-day',
    DAEUN_COUNT: 9,          // 표시할 대운 개수
    MIN_YEAR: 1900,
    MAX_YEAR: 2050           // 음력 변환 라이브러리 지원 범위
  };

  var RULES = {
    // 2.1 위치별 가중치
    weight: { yS: 1, mS: 1, hS: 1, yB: 1, mB: 3, dB: 1.5, hB: 1 },
    // 2.2 지장간 배분 (여기, 중기, 정기) / 중기 없을 때 (여기, 정기)
    hiddenRatio3: [0.1, 0.2, 0.7],
    hiddenRatio2: [0.2, 0.8],
    // 3.1 강약 경계값
    strength: [
      { min: 65, code: 'VERY_STRONG', label: '극신강', desc: '나를 돕는 기운이 매우 강한 사주' },
      { min: 52, code: 'STRONG', label: '신강', desc: '나를 돕는 기운이 강한 편인 사주' },
      { min: 45, code: 'BALANCED', label: '중화', desc: '기운이 고르게 균형을 이룬 사주' },
      { min: 33, code: 'WEAK', label: '신약', desc: '나를 돕는 기운이 약한 편인 사주' },
      { min: -1e9, code: 'VERY_WEAK', label: '극신약', desc: '나를 돕는 기운이 매우 약한 사주' }
    ],
    // 3.2 보정
    bonusDeukryeong: 5, bonusDeukji: 3, penaltyDayStemHap: 3,
    // 4.2 등급 기본 점수 (40점 만점), 가감점 한도
    gradeBase: { S: 40, A: 34, B: 28, C: 22, D: 20 },
    gradeAdjLimit: 8,
    // 6.2 대운·세운 십신별 점수 [신강, 중화, 신약]
    luckTable: {
      jae: [20, 12, -5], siksang: [15, 10, -5], gwan: [8, 5, -10], bigup: [-10, 0, 12], insung: [-5, 3, 10]
    },
    luckYongsin: 10, luckGisin: -10,
    luckStemRatio: 0.4, luckBranchRatio: 0.6,
    yearDaeunRatio: 0.6, yearSeunRatio: 0.4
  };

  /* =========================================================
   * 1. 기초 데이터
   * ========================================================= */
  var STEMS = ['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계'];
  var STEMS_HJ = '甲乙丙丁戊己庚辛壬癸';
  var BRANCHES = ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해'];
  var BRANCHES_HJ = '子丑寅卯辰巳午未申酉戌亥';
  var ZODIAC = ['쥐', '소', '호랑이', '토끼', '용', '뱀', '말', '양', '원숭이', '닭', '개', '돼지'];
  var EL = ['목', '화', '토', '금', '수'];
  var EL_HJ = ['木', '火', '土', '金', '水'];
  var EL_KEY = ['wood', 'fire', 'earth', 'metal', 'water'];
  var BRANCH_EL = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4];
  // 지장간 [여기, 중기, 정기] (천간 인덱스)
  var HIDDEN = [[8, null, 9], [9, 7, 5], [4, 2, 0], [0, null, 1], [1, 9, 4], [4, 6, 2],
                [2, 5, 3], [3, 1, 5], [4, 8, 6], [6, null, 7], [7, 3, 4], [4, 0, 8]];
  // 재고(財庫): 오행별 고지 (목→미, 화→술, 토→술[화토동법, 검토], 금→축, 수→진)
  var TOMB = [7, 10, 10, 1, 4];
  var YEOKMA = [2, 8, 5, 11]; // 인·신·사·해
  var GROUPS = ['bigup', 'siksang', 'jae', 'gwan', 'insung'];
  var GROUP_LABEL = { bigup: '비겁', siksang: '식상', jae: '재성', gwan: '관성', insung: '인성' };
  var GOD_NAMES = { bigup: ['비견', '겁재'], siksang: ['식신', '상관'], jae: ['편재', '정재'], gwan: ['편관', '정관'], insung: ['편인', '정인'] };
  var STEM_HAP = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9]]; // 갑기, 을경, 병신, 정임, 무계

  // 태어난 시간 코드 → 시계 기준 중간 시각(분)
  var HOUR_CODES = {
    'ja-late': { label: '야자시 (23:30~23:59)', mid: 23 * 60 + 45 },
    'ja-early': { label: '조자시 (00:00~01:29)', mid: 45 },
    chuk: { label: '축시 (01:30~03:29)', mid: 2 * 60 + 30 },
    'in': { label: '인시 (03:30~05:29)', mid: 4 * 60 + 30 },
    myo: { label: '묘시 (05:30~07:29)', mid: 6 * 60 + 30 },
    jin: { label: '진시 (07:30~09:29)', mid: 8 * 60 + 30 },
    sa: { label: '사시 (09:30~11:29)', mid: 10 * 60 + 30 },
    o: { label: '오시 (11:30~13:29)', mid: 12 * 60 + 30 },
    mi: { label: '미시 (13:30~15:29)', mid: 14 * 60 + 30 },
    sin: { label: '신시 (15:30~17:29)', mid: 16 * 60 + 30 },
    yu: { label: '유시 (17:30~19:29)', mid: 18 * 60 + 30 },
    sul: { label: '술시 (19:30~21:29)', mid: 20 * 60 + 30 },
    hae: { label: '해시 (21:30~23:29)', mid: 22 * 60 + 30 }
  };

  // 한국 서머타임 기간 [시작, 종료) — [검토] 정확한 전환 시각은 공식 자료로 재확인 필요
  var DST = [
    ['1948-06-01', '1948-09-13'], ['1949-04-03', '1949-09-11'], ['1950-04-01', '1950-09-10'],
    ['1951-05-06', '1951-09-09'], ['1955-05-05', '1955-09-09'], ['1956-05-20', '1956-09-30'],
    ['1957-05-05', '1957-09-22'], ['1958-05-04', '1958-09-21'], ['1959-05-03', '1959-09-20'],
    ['1960-05-01', '1960-09-18'], ['1987-05-10', '1987-10-11'], ['1988-05-08', '1988-10-09']
  ];
  // 표준시가 UTC+8:30이던 기간 [시작, 종료)
  var UTC830 = [['1908-04-01', '1912-01-01'], ['1954-03-21', '1961-08-10']];

  /* =========================================================
   * 2. 유틸리티
   * ========================================================= */
  function SajuError(msg) { this.name = 'SajuError'; this.message = msg; }
  SajuError.prototype = Object.create(Error.prototype);

  var stemEl = function (s) { return Math.floor(s / 2); };
  var isYang = function (s) { return s % 2 === 0; };
  var mod = function (a, n) { return ((a % n) + n) % n; };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var ymdKey = function (y, m, d) { return y * 10000 + m * 100 + d; };
  var parseKey = function (s) { var p = s.split('-'); return ymdKey(+p[0], +p[1], +p[2]); };
  function inPeriods(list, y, m, d) {
    var k = ymdKey(y, m, d);
    return list.some(function (p) { return k >= parseKey(p[0]) && k < parseKey(p[1]); });
  }
  function idx60(s, b) { for (var i = 0; i < 60; i++) if (i % 10 === s && i % 12 === b) return i; return -1; }
  function pillar(i) { return { s: mod(i, 60) % 10, b: mod(i, 60) % 12, i: mod(i, 60) }; }
  function ganzhiKo(p) { return STEMS[p.s] + BRANCHES[p.b]; }
  function ganzhiHj(p) { return STEMS_HJ[p.s] + BRANCHES_HJ[p.b]; }
  function parseHj(str) {
    var s = STEMS_HJ.indexOf(str[0]), b = BRANCHES_HJ.indexOf(str[1]);
    if (s < 0 || b < 0) throw new SajuError('간지 해석 실패: ' + str);
    return { s: s, b: b, i: idx60(s, b) };
  }
  // 일주: 2000-01-01 = 무오(戊午) = 60갑자 54번
  function dayPillar(y, m, d) {
    var days = Math.round(Date.UTC(y, m - 1, d) / 86400000);
    return pillar(days - 10957 + 54);
  }
  function deps() {
    var Solar = root.Solar, KLC = root.KoreanLunarCalendar;
    if (!Solar || !KLC) throw new SajuError('만세력 라이브러리(lunar.js, korean-lunar-calendar)가 로드되지 않았습니다.');
    return { Solar: Solar, KLC: KLC };
  }
  // 한국 표준시(naive ms) 시각의 연주·월주 (절기 기준)
  function yearMonthAt(tKst) {
    var bj = new Date(tKst - 3600000); // KST → 베이징 시간
    var solar = deps().Solar.fromYmdHms(bj.getUTCFullYear(), bj.getUTCMonth() + 1, bj.getUTCDate(),
      bj.getUTCHours(), bj.getUTCMinutes(), bj.getUTCSeconds());
    var lunar = solar.getLunar(), ec = lunar.getEightChar();
    return { year: parseHj(ec.getYear()), month: parseHj(ec.getMonth()), lunar: lunar };
  }
  function solarToMs(s) {
    return Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), s.getHour(), s.getMinute(), s.getSecond());
  }

  /* =========================================================
   * 3. 십신
   * ========================================================= */
  function groupOfEl(dEl, el) {
    if (el === dEl) return 'bigup';
    if (mod(dEl + 1, 5) === el) return 'siksang';
    if (mod(dEl + 2, 5) === el) return 'jae';
    if (mod(el + 2, 5) === dEl) return 'gwan';
    return 'insung';
  }
  function elOfGroup(dEl, g) { return mod(dEl + GROUPS.indexOf(g), 5); }
  function godOf(dayStem, stem) {
    var g = groupOfEl(stemEl(dayStem), stemEl(stem));
    return { group: g, name: GOD_NAMES[g][isYang(dayStem) === isYang(stem) ? 0 : 1] };
  }
  function branchGod(dayStem, b) { return godOf(dayStem, HIDDEN[b][2]); } // 정기 기준
  var isClash = function (a, b) { return mod(a - b, 12) === 6; };

  /* =========================================================
   * 4. 만세력 계산
   * ========================================================= */
  function calculate(input) {
    var D = deps();
    var warnings = [], corrections = [];
    var y = +input.year, m = +input.month, d = +input.day;
    var calendar = input.calendar || 'solar';
    var gender = input.gender === 'F' ? 'F' : 'M';

    if (calendar === 'lunar' || calendar === 'leap') {
      var k = new D.KLC();
      if (!k.setLunarDate(y, m, d, calendar === 'leap')) {
        throw new SajuError(calendar === 'leap' ? '입력한 해의 그 달에는 윤달이 없습니다. 음력(평달)로 다시 선택해 주세요.' : '존재하지 않는 음력 날짜입니다.');
      }
      var sc = k.getSolarCalendar(); y = sc.year; m = sc.month; d = sc.day;
    }
    var check = new Date(Date.UTC(y, m - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) throw new SajuError('존재하지 않는 날짜입니다.');
    if (y < CONFIG.MIN_YEAR || y > CONFIG.MAX_YEAR) throw new SajuError(CONFIG.MIN_YEAR + '년부터 ' + CONFIG.MAX_YEAR + '년 사이의 날짜만 계산할 수 있습니다.');

    var hourInfo = input.hour && HOUR_CODES[input.hour] ? HOUR_CODES[input.hour] : null;
    var hourKnown = !!hourInfo;
    var t = Date.UTC(y, m - 1, d) + (hourKnown ? hourInfo.mid : 12 * 60) * 60000;
    if (hourKnown) {
      if (inPeriods(DST, y, m, d)) { t -= 3600000; corrections.push('태어난 날이 서머타임 기간이라 시계 시간에서 1시간을 뺐습니다.'); }
      if (inPeriods(UTC830, y, m, d)) { t += 1800000; corrections.push('당시 표준시(UTC+8:30)를 현재 표준시 기준으로 30분 보정했습니다.'); }
    }
    var nd = new Date(t);
    var minOfDay = nd.getUTCHours() * 60 + nd.getUTCMinutes();
    var dy = nd.getUTCFullYear(), dm = nd.getUTCMonth() + 1, dd = nd.getUTCDate();

    // 시지 (경계: 매시 30분 = 한국 경도 보정 약 30분이 반영된 12시진 기준)
    var hourB = null;
    if (hourKnown) {
      hourB = Math.floor(mod(minOfDay + 30, 1440) / 120);
      if (CONFIG.JASI_MODE === 'next-day' && minOfDay >= 23 * 60 + 30) {
        var nx = new Date(Date.UTC(dy, dm - 1, dd + 1)); dy = nx.getUTCFullYear(); dm = nx.getUTCMonth() + 1; dd = nx.getUTCDate();
      }
    }
    var dayP = dayPillar(dy, dm, dd);
    var ym = yearMonthAt(t);
    if (!hourKnown) {
      var a = yearMonthAt(Date.UTC(y, m - 1, d, 0, 0)), b = yearMonthAt(Date.UTC(y, m - 1, d, 23, 59));
      if (a.month.i !== b.month.i) warnings.push('태어난 날에 절기가 바뀝니다(절입일). 태어난 시간에 따라 월주' + (a.year.i !== b.year.i ? '와 연주' : '') + '가 달라질 수 있어 정오 기준으로 계산했습니다. 정확한 결과를 위해 태어난 시간을 입력해 주세요.');
      warnings.push('태어난 시간 정보가 없어 시주를 제외한 여섯 글자로 분석했습니다. 일부 결과의 정확도가 낮을 수 있습니다.');
    }
    var hourP = hourKnown ? pillar(idx60(mod((dayP.s % 5) * 2 + hourB, 10), hourB)) : null;

    // 대운: 양남음녀 순행, 음남양녀 역행 / 대운수 = 절입까지 일수 ÷ 3 (반올림)
    var forward = isYang(ym.year.s) === (gender === 'M');
    var jie = forward ? ym.lunar.getNextJie(false) : ym.lunar.getPrevJie(false);
    var jieKst = solarToMs(jie.getSolar()) + 3600000;
    var jieDays = Math.abs(jieKst - t) / 86400000;
    var startAge = Math.max(1, Math.round(jieDays / 3));
    var daeun = [];
    for (var i = 1; i <= CONFIG.DAEUN_COUNT; i++) {
      var dp = pillar(ym.month.i + (forward ? i : -i));
      var age = startAge + 10 * (i - 1);
      daeun.push({ s: dp.s, b: dp.b, i: dp.i, age: age, ageEnd: age + 9, yearStart: y + age, yearEnd: y + age + 9 });
    }

    var pillars = { year: ym.year, month: ym.month, day: dayP, hour: hourP };
    var base = {
      input: { name: input.name || '', calendar: calendar, inputDate: [+input.year, +input.month, +input.day], gender: gender, hour: input.hour || null, hourLabel: hourKnown ? hourInfo.label : '시간 모름' },
      solarDate: { year: y, month: m, day: d },
      pillars: pillars,
      hourKnown: hourKnown,
      daeunInfo: { forward: forward, startAge: startAge, jieName: jie.getName(), jieDays: Math.round(jieDays * 10) / 10 },
      daeun: daeun,
      corrections: corrections,
      warnings: warnings,
      zodiac: ZODIAC[ym.year.b]
    };
    return analyze(base, input.today ? new Date(input.today) : new Date());
  }

  /* =========================================================
   * 5. 재물운 분석 (규칙표 v0.1)
   * ========================================================= */
  function analyze(r, today) {
    var P = r.pillars, ds = P.day.s, dEl = stemEl(ds), W = RULES.weight;
    var hasHour = !!P.hour;

    // --- 2. 세력 계산 ---
    var elPow = [0, 0, 0, 0, 0], godPow = {}, grpPow = { bigup: 0, siksang: 0, jae: 0, gwan: 0, insung: 0 };
    ['비견', '겁재', '식신', '상관', '편재', '정재', '편관', '정관', '편인', '정인'].forEach(function (n) { godPow[n] = 0; });
    function addStem(s, w) { var g = godOf(ds, s); elPow[stemEl(s)] += w; godPow[g.name] += w; grpPow[g.group] += w; }
    function addBranch(b, w) {
      var h = HIDDEN[b];
      if (h[1] === null) { addStem(h[0], w * RULES.hiddenRatio2[0]); addStem(h[2], w * RULES.hiddenRatio2[1]); }
      else { addStem(h[0], w * RULES.hiddenRatio3[0]); addStem(h[1], w * RULES.hiddenRatio3[1]); addStem(h[2], w * RULES.hiddenRatio3[2]); }
    }
    addStem(P.year.s, W.yS); addStem(P.month.s, W.mS); if (hasHour) addStem(P.hour.s, W.hS);
    addBranch(P.year.b, W.yB); addBranch(P.month.b, W.mB); addBranch(P.day.b, W.dB); if (hasHour) addBranch(P.hour.b, W.hB);
    var total = elPow.reduce(function (a, b) { return a + b; }, 0);
    var pct = function (v) { return Math.round(v / total * 1000) / 10; };
    var ratio = {}; GROUPS.forEach(function (g) { ratio[g] = pct(grpPow[g]); });
    var godRatio = {}; Object.keys(godPow).forEach(function (n) { godRatio[n] = pct(godPow[n]); });
    var elRatio = elPow.map(pct);

    // 오행 글자 수 (일간 포함, 표시용)
    var elCount = [0, 0, 0, 0, 0];
    ['year', 'month', 'day', 'hour'].forEach(function (k) { if (P[k]) { elCount[stemEl(P[k].s)]++; elCount[BRANCH_EL[P[k].b]]++; } });

    // --- 3. 강약 ---
    var sIndex = ratio.bigup + ratio.insung;
    var notes = [];
    var mg = branchGod(ds, P.month.b).group, dg = branchGod(ds, P.day.b).group;
    if (mg === 'bigup' || mg === 'insung') { sIndex += RULES.bonusDeukryeong; notes.push('득령'); }
    if (dg === 'bigup' || dg === 'insung') { sIndex += RULES.bonusDeukji; notes.push('득지'); }
    var hapWith = [P.month.s].concat(hasHour ? [P.hour.s] : []);
    if (hapWith.some(function (s) { return STEM_HAP.some(function (p) { return (p[0] === ds && p[1] === s) || (p[1] === ds && p[0] === s); }); })) { sIndex -= RULES.penaltyDayStemHap; notes.push('일간 합'); }
    sIndex = Math.round(sIndex * 10) / 10;
    var strength = RULES.strength.filter(function (x) { return sIndex >= x.min; })[0];
    var sCat = (strength.code === 'STRONG' || strength.code === 'VERY_STRONG') ? 0 : strength.code === 'BALANCED' ? 1 : 2;

    // 종격 후보 (MVP: 표시만 하고 일반 규칙 적용)
    var special = null;
    if (strength.code === 'VERY_WEAK' && ratio.bigup + ratio.insung < 8 && ratio.jae >= 40) special = '종재격 후보';
    if (strength.code === 'VERY_STRONG' && ratio.jae + ratio.gwan + ratio.siksang < 8) special = '종강격 후보';

    // --- 4. 재물 그릇 ---
    var jaeEl = elOfGroup(dEl, 'jae');
    var branches = ['year', 'month', 'day', 'hour'].filter(function (k) { return P[k]; }).map(function (k) { return P[k].b; });
    var stems = ['year', 'month', 'hour'].filter(function (k) { return P[k]; }).map(function (k) { return P[k].s; });
    var jaeR = ratio.jae, hasSiksang = ratio.siksang >= 5;
    var jaeCol = jaeR === 0 ? 0 : jaeR < 15 ? 1 : jaeR < 30 ? 2 : 3;
    var matrix = [
      [hasSiksang ? 'A' : 'B', 'A', 'S', 'S'],   // 신강·극신강
      [hasSiksang ? 'B' : 'C', 'B', 'A', 'A'],   // 중화
      ['C', 'C', 'B', 'D']                       // 신약·극신약
    ];
    var grade = matrix[sCat][jaeCol];
    var factors = [];
    var jaeInStem = stems.some(function (s) { return stemEl(s) === jaeEl; });
    var jaeInBranch = branches.some(function (b) { return HIDDEN[b].some(function (h) { return h !== null && stemEl(h) === jaeEl; }); });
    var jaeBranches = branches.filter(function (b) { return BRANCH_EL[b] === jaeEl; });
    var jaeClashCount = 0;
    jaeBranches.forEach(function (jb) { branches.forEach(function (b) { if (isClash(jb, b)) jaeClashCount++; }); });
    if (ratio.siksang >= 10 && jaeR >= 10) factors.push({ code: 'SIKSANG_SAENGJAE', sign: 1, pts: 8, name: '식상생재', desc: '재능이 돈으로 바뀌는 흐름' });
    if (jaeR >= 10 && ratio.gwan >= 10 && sCat === 0) factors.push({ code: 'JAE_SAENG_GWAN', sign: 1, pts: 5, name: '재생관', desc: '재물이 지위·안정으로 이어짐' });
    if (branches.indexOf(TOMB[jaeEl]) >= 0) factors.push({ code: 'JAEGO', sign: 1, pts: 5, name: '재고(財庫)', desc: '재물을 저장하는 창고가 있음' });
    if (jaeInStem && jaeInBranch) factors.push({ code: 'JAE_ROOTED', sign: 1, pts: 5, name: '재성 투출', desc: '드러나고 뿌리 있는 재물' });
    else if (!jaeInStem && jaeInBranch) factors.push({ code: 'JAE_HIDDEN', sign: 1, pts: 2, name: '숨은 재성', desc: '숨은 재물, 늦게 드러남' });
    if (ratio.bigup >= 30 && jaeR < 15) factors.push({ code: 'GUNGEOP', sign: -1, pts: -10, name: '군겁쟁재', desc: '재물을 두고 경쟁이 생김' });
    if (jaeClashCount > 0) factors.push({ code: 'JAE_CLASH', sign: -1, pts: -5, name: '재성 충', desc: '재물 흐름의 변동이 큼' });

    // --- 8. 용신 ---
    var yongsin, ysMethod;
    var mb = P.month.b;
    if ([11, 0, 1].indexOf(mb) >= 0 && elRatio[1] < 10) { yongsin = 1; ysMethod = '조후'; }
    else if ([5, 6, 7].indexOf(mb) >= 0 && elRatio[4] < 10) { yongsin = 4; ysMethod = '조후'; }
    else {
      ysMethod = '억부';
      if (sCat === 0) yongsin = elOfGroup(dEl, ratio.jae <= ratio.siksang ? 'jae' : 'siksang');
      else if (sCat === 1) yongsin = jaeEl;
      else {
        var biggest = ['jae', 'siksang', 'gwan'].sort(function (a, b) { return ratio[b] - ratio[a]; })[0];
        yongsin = elOfGroup(dEl, biggest === 'jae' ? 'bigup' : 'insung');
      }
    }
    var gisin = mod(yongsin + 3, 5);

    // --- 6. 대운·세운 점수 ---
    function partScore(stemOrBranchEl, group) {
      var v = RULES.luckTable[group][sCat];
      if (stemOrBranchEl === yongsin) v += RULES.luckYongsin;
      if (stemOrBranchEl === gisin) v += RULES.luckGisin;
      return v;
    }
    function luckScore(p) {
      var sg = godOf(ds, p.s).group, bg = branchGod(ds, p.b).group;
      return RULES.luckStemRatio * partScore(stemEl(p.s), sg) + RULES.luckBranchRatio * partScore(BRANCH_EL[p.b], bg);
    }
    var toValue = function (s) { return clamp(Math.round(50 + s * 1.6), 8, 96); };
    r.daeun.forEach(function (x) { x.score = Math.round(luckScore(x) * 10) / 10; x.value = toValue(x.score); x.god = godOf(ds, x.s).name + '·' + branchGod(ds, x.b).name; });

    // 재다신약 + 인비 운 없음 (앞으로 3개 대운)
    if (grade === 'D') {
      var age0 = ageAt(r.solarDate, today);
      var upcoming = r.daeun.filter(function (x) { return x.ageEnd >= age0; }).slice(0, 3);
      var helped = upcoming.some(function (x) { var g1 = godOf(ds, x.s).group, g2 = branchGod(ds, x.b).group; return ['bigup', 'insung'].indexOf(g1) >= 0 || ['bigup', 'insung'].indexOf(g2) >= 0; });
      if (!helped) factors.push({ code: 'JAEDA_SINYAK', sign: -1, pts: -8, name: '재다신약', desc: '재물을 감당할 힘 보강 필요' });
    }
    var adj = clamp(factors.reduce(function (a, f) { return a + f.pts; }, 0), -RULES.gradeAdjLimit, RULES.gradeAdjLimit);
    var gradeScore = clamp(RULES.gradeBase[grade] + adj, 0, 40);

    var age = ageAt(r.solarDate, today);
    function daeunAtAge(a) { var cur = null; r.daeun.forEach(function (x) { if (a >= x.age) cur = x; }); return cur; }
    function seun(Y) { return pillar(idx60(mod(Y - 4, 10), mod(Y - 4, 12))); }
    function yearScore(Y) {
      var sp = seun(Y), dun = daeunAtAge(Y - r.solarDate.year);
      var ss = luckScore(sp);
      return { sp: sp, seunScore: ss, score: dun ? RULES.yearDaeunRatio * dun.score + RULES.yearSeunRatio * ss : ss, daeun: dun };
    }
    // 연도 점수 분포 (20~80세) → 상위 10% 기준
    var all = [];
    for (var a = 20; a <= 80; a++) all.push(yearScore(r.solarDate.year + a).score);
    all.sort(function (p, q) { return q - p; });
    var topCut = all[Math.floor(all.length * 0.1)];

    var nowY = today.getFullYear();
    var targetYear = today.getMonth() === 11 ? nowY + 1 : nowY; // 12월에는 다음 해를 '올해'로 안내
    function yearInfo(Y) {
      var ys = yearScore(Y), sp = ys.sp, events = [];
      var sg = godOf(ds, sp.s).group, bg = branchGod(ds, sp.b).group;
      if (ys.score >= topCut) events.push({ code: 'PEAK', icon: '💰', name: '재물 기회의 해', desc: '돈길이 크게 열리는 해' });
      var tomb = TOMB[jaeEl];
      if (branches.indexOf(tomb) >= 0 && isClash(sp.b, tomb)) events.push({ code: 'OPEN_TOMB', icon: '🔓', name: '재고가 열리는 해', desc: '묶여 있던 재물이 풀리는 시기' });
      if ((sg === 'bigup' || bg === 'bigup') && sCat === 0 && jaeBranches.some(function (jb) { return isClash(sp.b, jb); })) events.push({ code: 'LOSS', icon: '⚠️', name: '손재 주의', desc: '투자·보증·동업은 신중하게' });
      else if (jaeBranches.some(function (jb) { return isClash(sp.b, jb); })) events.push({ code: 'CHANGE', icon: '🔄', name: '변동의 해', desc: '재물 흐름이 바뀌는 해, 이직·이사 가능성' });
      return { year: Y, ganzhi: ganzhiKo(sp), ganzhiHj: ganzhiHj(sp), score: Math.round(ys.score * 10) / 10, value: toValue(ys.score), events: events, god: godOf(ds, sp.s).name + '·' + branchGod(ds, sp.b).name };
    }
    var target = yearInfo(targetYear);
    var next10 = []; for (var Y = targetYear; Y < targetYear + 10; Y++) next10.push(yearInfo(Y));

    // --- 5. 돈 버는 유형 ---
    var strongish = sCat === 0, gp = godRatio;
    var yeokmaCnt = branches.filter(function (b) { return YEOKMA.indexOf(b) >= 0; }).length;
    var typeRules = [
      ['ENTREPRENEUR', strongish && ratio.siksang >= 15 && gp['편재'] >= gp['정재'] && jaeR > 0],
      ['CREATOR', ratio.siksang >= 25 && jaeR > 0],
      ['INVESTOR', gp['편재'] > gp['정재'] && jaeR >= 20 && sCat <= 1],
      ['TRADER', gp['편재'] > 0 && yeokmaCnt >= 2],
      ['CAREER', ratio.gwan >= 20 && gp['정재'] > 0],
      ['SAVER', gp['정재'] > gp['편재']],
      ['EXPERT', ratio.insung >= 25 && (ratio.gwan > 0 || ratio.siksang > 0)],
      ['NETWORK', ratio.bigup >= 30 && ratio.siksang > 0]
    ].filter(function (x) { return x[1]; }).map(function (x) { return x[0]; });
    if (typeRules.length === 0) typeRules.push('LATE_BLOOMER');
    var mainType = TYPES[typeRules[0]], subType = typeRules[1] ? TYPES[typeRules[1]] : null;

    // --- 7. 리스크 ---
    var risks = [];
    if (ratio.bigup >= 30 && jaeR < 15) risks.push(RISKS.RIVALRY);
    if (grade === 'D') risks.push(RISKS.OVERFLOW);
    if (gp['상관'] >= 20 && gp['편재'] > 0) risks.push(RISKS.IMPULSE);
    if (jaeClashCount >= 2) risks.push(RISKS.VOLATILE);
    if (ratio.insung >= 35 && jaeR < 15) risks.push(RISKS.STAGNANT);
    if (ratio.gwan >= 30 && ratio.siksang === 0) risks.push(RISKS.RIGID);
    var shownRisks = risks.slice(0, 2);

    // --- 9. 종합 점수 ---
    var curDaeun = daeunAtAge(age);
    var curDaeunScore = curDaeun ? curDaeun.score : 0;
    var pDaeun = clamp((curDaeunScore + 20) / 50 * 25, 0, 25);
    var pYear = clamp((target.score + 20) / 50 * 15, 0, 15);
    var pStable = clamp(15 - 4 * risks.length, 0, 15);
    var tp = seun(targetYear);
    var yongIn = function (p) { return p && (stemEl(p.s) === yongsin || BRANCH_EL[p.b] === yongsin); };
    var pYong = (yongIn(curDaeun) || yongIn(tp)) ? 5 : 0;
    var raw = Math.round(gradeScore + pDaeun + pYear + pStable + pYong);
    var display = Math.round(50 + raw * 0.5); // 노출 점수: 50~100으로 환산

    // 최고 대운
    var peak = r.daeun.slice().sort(function (p, q) { return q.score - p.score || p.age - q.age; })[0];
    var peakIdx = r.daeun.indexOf(peak);

    // 결과 정리
    r.analysis = {
      ratio: ratio, godRatio: godRatio, elRatio: elRatio, elCount: elCount,
      strength: { index: sIndex, code: strength.code, label: strength.label, desc: strength.desc, notes: notes },
      special: special,
      grade: { code: grade, name: GRADES[grade].name, score: gradeScore, text: GRADES[grade].text, factors: factors },
      types: { main: mainType, sub: subType },
      yongsin: { el: yongsin, name: EL[yongsin], hanja: EL_HJ[yongsin], key: EL_KEY[yongsin], gisin: EL[gisin], method: ysMethod },
      lucky: LUCKY[yongsin],
      risks: shownRisks,
      age: age,
      currentDaeun: curDaeun,
      peak: peak, peakIdx: peakIdx,
      target: target, next10: next10,
      score: { raw: raw, display: display, parts: { grade: gradeScore, daeun: Math.round(pDaeun), year: Math.round(pYear), stable: pStable, yongsin: pYong } },
      summary: summaryOf(display),
      dayMaster: { stem: STEMS[ds], hanja: STEMS_HJ[ds], el: EL[dEl], elHanja: EL_HJ[dEl], desc: DAY_DESC[ds] }
    };
    r.analysis.tags = buildTags(r.analysis);
    return r;
  }

  function ageAt(sd, today) {
    var a = today.getFullYear() - sd.year;
    if (today.getMonth() + 1 < sd.month || (today.getMonth() + 1 === sd.month && today.getDate() < sd.day)) a--;
    return a;
  }

  /* =========================================================
   * 6. 해석 문구 (직접 작성한 템플릿)
   * ========================================================= */
  var GRADES = {
    S: { name: '황금 곳간', text: '큰 재물을 담고도 흔들리지 않는 그릇을 타고났습니다. 들어온 돈을 지키는 힘이 강해서, 기회가 왔을 때 과감하게 잡을수록 그릇이 더 커집니다.' },
    A: { name: '든든한 금고', text: '재물을 꾸준히 모으고 불릴 수 있는 그릇입니다. 재물을 감당하는 힘과 재물의 기운이 잘 어울려 있어, 흐름을 타면 안정적으로 자산이 쌓입니다.' },
    B: { name: '성장하는 저금통', text: '노력과 시기에 따라 크게 달라지는 그릇입니다. 지금보다 앞으로 키워갈 여지가 큰 사주라서, 좋은 운이 들어올 때 기반을 다져두면 그릇이 한 단계 커집니다.' },
    C: { name: '숨은 보물상자', text: '직접 쫓는 돈보다 사람, 기술, 자격, 문서를 통해 재물이 만들어지는 그릇입니다. 실력과 신뢰를 먼저 쌓으면 재물이 뒤따라오는 구조예요.' },
    D: { name: '넘치는 물항아리', text: '돈이 들어오는 기운은 강한데, 그만큼 담고 지키는 힘이 중요한 그릇입니다. 관리 습관만 잡으면 들어오는 만큼 크게 남길 수 있어요.' }
  };
  var TYPES = {
    ENTREPRENEUR: { code: 'ENTREPRENEUR', icon: '🏆', name: '황금 사업가형', short: '황금사업가형', desc: '남이 만든 판보다 내가 만든 판에서 크게 버는 타입입니다. 기획하고 실행하는 힘이 수익으로 이어집니다.' },
    CREATOR: { code: 'CREATOR', icon: '🎨', name: '재능 수익형', short: '재능수익형', desc: '기술, 콘텐츠, 아이디어처럼 나만의 재능을 상품으로 만들 때 강합니다.' },
    INVESTOR: { code: 'INVESTOR', icon: '📈', name: '투자 감각형', short: '투자감각형', desc: '흐름을 읽고 자산을 굴려서 불리는 데 감각이 있는 타입입니다.' },
    TRADER: { code: 'TRADER', icon: '🚚', name: '유통·이동형', short: '유통이동형', desc: '사람과 물건을 움직이고 연결할 때 돈이 되는 타입입니다. 움직일수록 기회가 옵니다.' },
    CAREER: { code: 'CAREER', icon: '🏢', name: '조직 성공형', short: '조직성공형', desc: '조직 안에서 직위와 연봉을 차곡차곡 올려 재물을 쌓는 타입입니다.' },
    SAVER: { code: 'SAVER', icon: '🏦', name: '꾸준한 축재형', short: '꾸준한축재형', desc: '성실하게 모으고 지키는 힘이 강한 타입입니다. 시간이 갈수록 자산이 단단해집니다.' },
    EXPERT: { code: 'EXPERT', icon: '📜', name: '전문 자격형', short: '전문자격형', desc: '자격증, 전문 지식, 문서와 계약을 통해 재물을 만드는 타입입니다.' },
    NETWORK: { code: 'NETWORK', icon: '🤝', name: '인맥 협업형', short: '인맥협업형', desc: '동료, 파트너와 함께 판을 키울 때 더 크게 버는 타입입니다.' },
    LATE_BLOOMER: { code: 'LATE_BLOOMER', icon: '🌱', name: '대기만성형', short: '대기만성형', desc: '젊을 때 다진 기반이 중년 이후 큰 재물로 피어나는 타입입니다.' }
  };
  var RISKS = {
    RIVALRY: { code: 'RIVALRY', icon: '🤝', name: '나눠지는 돈', desc: '가까운 사람과의 돈거래에서 재물이 새기 쉽습니다.', tip: '동업·보증·돈 빌려주기는 반드시 계약서로 선을 분명히 하세요.' },
    OVERFLOW: { code: 'OVERFLOW', icon: '🌊', name: '넘치는 돈', desc: '들어오는 만큼 나가는 구멍도 커지기 쉬운 구조입니다.', tip: '수입이 생기면 먼저 떼어 두는 자동 저축을 만들어 보세요.' },
    IMPULSE: { code: 'IMPULSE', icon: '🛍️', name: '기분 지출', desc: '기분이 좋거나 스트레스가 클 때 지출이 커지는 경향이 있어요.', tip: '큰 결제는 하루 묵혀 두는 규칙을 만들어 보세요.' },
    VOLATILE: { code: 'VOLATILE', icon: '🎢', name: '출렁이는 돈', desc: '재물 흐름에 오르내림이 큰 편입니다.', tip: '한 곳에 몰지 말고 나눠서 투자하고, 비상금을 따로 두세요.' },
    STAGNANT: { code: 'STAGNANT', icon: '⏳', name: '묶이는 돈', desc: '생각과 준비는 많은데 실행이 늦어 기회를 놓치기 쉬워요.', tip: '작은 금액이라도 먼저 시작해 보는 연습이 도움이 됩니다.' },
    RIGID: { code: 'RIGID', icon: '🔒', name: '놓치는 기회', desc: '안정만 추구하다 보면 재물이 커질 기회를 놓칠 수 있어요.', tip: '수입원을 하나 더 만드는 작은 도전을 계획해 보세요.' }
  };
  var LUCKY = [
    { color: '초록·청색', swatch: '#3E9B5F', number: '3, 8', dir: '동쪽', item: '식물·나무 소품', jobs: ['교육', '출판', '의류·패션', '원예·농업', '콘텐츠 기획', '복지·상담'],
      habits: ['책상이나 거실에 작은 식물을 두고 가꿔 보세요.', '아침 산책처럼 하루를 일찍 여는 습관이 재물운을 북돋아 줍니다.', '중요한 계획은 동쪽을 향한 자리에서 세워 보세요.'] },
    { color: '빨강·주황', swatch: '#E2683C', number: '2, 7', dir: '남쪽', item: '밝은 조명·캔들', jobs: ['미디어·광고', 'IT 서비스', '뷰티', '외식', '에너지', '엔터테인먼트'],
      habits: ['집과 사무실을 밝게 유지하고 햇빛을 자주 쬐세요.', '사람을 만나고 나를 드러낼수록 돈길이 열립니다.', '중요한 미팅은 남쪽 방향의 장소에서 해 보세요.'] },
    { color: '노랑·베이지', swatch: '#D9A93F', number: '5, 10', dir: '중앙', item: '도자기·흙 소품', jobs: ['부동산', '건설', '중개', '농업·식품', '컨설팅', '물류 거점'],
      habits: ['주변을 정리정돈하면 흩어진 재물이 모입니다.', '등산처럼 땅을 밟는 활동이 기운을 안정시켜 줍니다.', '집의 중심 공간을 깨끗하게 비워 두세요.'] },
    { color: '흰색·금색', swatch: '#E6E8EC', number: '4, 9', dir: '서쪽', item: '금속 소품', jobs: ['금융·재테크', '법률·계약', '회계·세무', '기계·장비', 'IT 인프라', '컨설팅'],
      habits: ['지갑은 깔끔하게 정리하고, 영수증은 그날그날 비우세요.', '매달 같은 날 자동 저축처럼 규칙적인 습관이 재물을 붙잡아 줍니다.', '중요한 계약이나 미팅은 서쪽 방향의 장소에서 해 보세요.'] },
    { color: '검정·남색', swatch: '#2B3E6B', number: '1, 6', dir: '북쪽', item: '물·유리 소품', jobs: ['무역', '유통', '물류', '수산·음료', '여행', '데이터·연구'],
      habits: ['물을 자주 마시고, 수영처럼 물과 가까운 활동을 해 보세요.', '여행과 이동이 새로운 돈길을 열어 줍니다.', '중요한 결정은 북쪽 방향의 조용한 곳에서 내려 보세요.'] }
  ];
  var DAY_DESC = ['큰 나무처럼 곧고 추진력 있는', '풀과 덩굴처럼 유연하고 적응력 좋은', '태양처럼 밝고 적극적인', '촛불처럼 따뜻하고 섬세한', '큰 산처럼 듬직하고 믿음직한',
    '기름진 논밭처럼 포용력 있고 실속 있는', '단단한 쇠처럼 결단력 있는', '보석처럼 예리하고 섬세한', '큰 바다처럼 스케일이 큰', '빗물처럼 지혜롭고 유연한'];
  function summaryOf(score) {
    if (score >= 90) return '돈길이 활짝 열린 사주입니다';
    if (score >= 80) return '재물운이 탄탄하게 받쳐주는 사주입니다';
    if (score >= 70) return '시기를 잘 잡으면 크게 도약하는 사주입니다';
    if (score >= 60) return '꾸준함이 큰 재물로 바뀌는 사주입니다';
    return '숨은 돈길을 찾으면 반전이 있는 사주입니다';
  }
  function buildTags(a) {
    var t = ['#' + a.types.main.short];
    var f = a.grade.factors.filter(function (x) { return x.sign > 0; })[0];
    if (f) t.push('#' + f.name.replace(/\(.*\)/, '').replace(/\s/g, ''));
    if (a.peak) t.push('#' + (Math.floor(a.peak.age / 10) * 10) + '대대운');
    t.push('#' + a.grade.name.replace(/\s/g, ''));
    return t;
  }

  return {
    calculate: calculate,
    CONFIG: CONFIG, RULES: RULES, HOUR_CODES: HOUR_CODES,
    STEMS: STEMS, STEMS_HJ: STEMS_HJ, BRANCHES: BRANCHES, BRANCHES_HJ: BRANCHES_HJ,
    EL: EL, EL_HJ: EL_HJ, EL_KEY: EL_KEY, BRANCH_EL: BRANCH_EL, GROUP_LABEL: GROUP_LABEL,
    stemEl: stemEl, godOf: godOf, branchGod: branchGod, dayPillar: dayPillar, ganzhiKo: ganzhiKo, ganzhiHj: ganzhiHj,
    SajuError: SajuError
  };
});
