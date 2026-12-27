/* 돈길찾기 사주 엔진 테스트 — 실행: node tests/saju-engine.test.js */
const path = require('path');
const lib = p => path.join(__dirname, '..', 'js', 'lib', p);
Object.assign(globalThis, require(lib('lunar.js')));
globalThis.KoreanLunarCalendar = require(lib('korean-lunar-calendar.min.js'));
const S = require(path.join(__dirname, '..', 'js', 'saju-engine.js'));
const { Solar } = globalThis;

let pass = 0, fail = 0;
function eq(name, actual, expected) {
  if (actual === expected) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name, '\n     기대:', expected, '\n     결과:', actual); }
}
const gz = p => S.ganzhiKo(p);
const calc = o => S.calculate(Object.assign({ gender: 'M', calendar: 'solar', today: '2026-12-27' }, o));

console.log('\n[1] 일주 (60갑자)');
eq('2000-01-01 = 무오일 (널리 알려진 기준일)', gz(S.dayPillar(2000, 1, 1)), '무오');
// lunar-javascript의 일주와 1900~2050년 매일 비교
let mism = 0;
for (let t = Date.UTC(1900, 0, 1); t <= Date.UTC(2050, 11, 31); t += 86400000) {
  const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dd = d.getUTCDate();
  const lib = Solar.fromYmdHms(y, m, dd, 12, 0, 0).getLunar().getDayInGanZhi();
  if (S.ganzhiHj(S.dayPillar(y, m, dd)) !== lib) mism++;
}
eq('1900~2050년 전체 날짜 일주가 lunar-javascript와 일치 (불일치 0일)', mism, 0);

console.log('\n[2] 연주 · 월주 (절기 기준, 한국 시간)');
// 2026 입춘: 베이징 04:02:08 = 한국 05:02:08 / 시진 중간값을 쓰므로 직접 시각 테스트는 인시(04:30, 입춘 전) vs 묘시(06:30, 입춘 후)
eq('2026-02-04 인시(04:30) → 입춘 전이라 을사년 기축월', (r => gz(r.pillars.year) + ' ' + gz(r.pillars.month))(calc({ year: 2026, month: 2, day: 4, hour: 'in' })), '을사 기축');
eq('2026-02-04 묘시(06:30) → 입춘 후라 병오년 경인월', (r => gz(r.pillars.year) + ' ' + gz(r.pillars.month))(calc({ year: 2026, month: 2, day: 4, hour: 'myo' })), '병오 경인');
eq('1990-06-15 → 경오년 임오월', (r => gz(r.pillars.year) + ' ' + gz(r.pillars.month))(calc({ year: 1990, month: 6, day: 15, hour: 'o' })), '경오 임오');
eq('2024-01-01 → 입춘 전이라 계묘년 갑자월', (r => gz(r.pillars.year) + ' ' + gz(r.pillars.month))(calc({ year: 2024, month: 1, day: 1, hour: 'o' })), '계묘 갑자');

console.log('\n[3] 시주 (시두법)');
// 2000-01-01 무오일: 무·계일 자시 = 임자
eq('무오일 조자시 → 임자시', gz(calc({ year: 2000, month: 1, day: 1, hour: 'ja-early' }).pillars.hour), '임자');
eq('무오일 오시 → 무오시', gz(calc({ year: 2000, month: 1, day: 1, hour: 'o' }).pillars.hour), '무오');
// 야자시: 1999-12-31 23:45 → 다음 날(무오) 일주, 임자시
const late = calc({ year: 1999, month: 12, day: 31, hour: 'ja-late' });
eq('1999-12-31 야자시 → 다음 날 일주(무오)', gz(late.pillars.day), '무오');
eq('1999-12-31 야자시 → 임자시', gz(late.pillars.hour), '임자');

console.log('\n[4] 표준시 · 서머타임 보정');
const dst = calc({ year: 1988, month: 7, day: 1, hour: 'o' }); // 서머타임: 12:30 → 11:30 = 오시 시작 → 사시 끝? (11:30은 오시)
eq('1988-07-01 오시(시계 12:30) → 서머타임 보정 후 11:30, 여전히 오시', S.BRANCHES[dst.pillars.hour.b], '오');
const dst2 = calc({ year: 1988, month: 7, day: 1, hour: 'mi' }); // 14:30 → 13:30 = 미시 시작
eq('1988-07-01 미시(14:30) → 보정 후 13:30, 미시', S.BRANCHES[dst2.pillars.hour.b], '미');
const dst3 = calc({ year: 1988, month: 7, day: 1, hour: 'ja-early' }); // 00:45 → 전날 23:45 → 야자시 → 다음 날(=7/1) 일주
eq('1988-07-01 조자시(00:45) → 보정 후 전날 23:45, 일주는 7/1 그대로', gz(dst3.pillars.day), gz(S.dayPillar(1988, 7, 1)));
eq('서머타임 보정 안내 문구 생성', dst.corrections.length, 1);
eq('1990년은 보정 없음', calc({ year: 1990, month: 7, day: 1, hour: 'o' }).corrections.length, 0);

console.log('\n[5] 음력 입력 (한국천문연구원 기준)');
eq('음력 1956-01-21 → 양력 1956-03-03 (라이브러리 문서 예시)', (r => `${r.solarDate.year}-${r.solarDate.month}-${r.solarDate.day}`)(calc({ year: 1956, month: 1, day: 21, calendar: 'lunar', hour: 'o' })), '1956-3-3');
eq('음력 2023 윤2월 1일 → 양력 2023-03-22', (r => `${r.solarDate.year}-${r.solarDate.month}-${r.solarDate.day}`)(calc({ year: 2023, month: 2, day: 1, calendar: 'leap', hour: 'o' })), '2023-3-22');
let err = ''; try { calc({ year: 2024, month: 3, day: 1, calendar: 'leap' }); } catch (e) { err = e.name; }
eq('윤달이 없는 달을 윤달로 입력하면 오류', err, 'SajuError');

console.log('\n[6] 대운');
const m = calc({ year: 1990, month: 6, day: 15, hour: 'o', gender: 'M' }); // 경(양)년 남자 → 순행
const f = calc({ year: 1990, month: 6, day: 15, hour: 'o', gender: 'F' }); // 경(양)년 여자 → 역행
eq('양년생 남성 → 순행', m.daeunInfo.forward, true);
eq('양년생 여성 → 역행', f.daeunInfo.forward, false);
eq('순행 첫 대운 = 월주 다음 간지 (임오 → 계미)', gz(m.daeun[0]), '계미');
eq('역행 첫 대운 = 월주 이전 간지 (임오 → 신사)', gz(f.daeun[0]), '신사');
eq('남녀 대운수 합 ≈ 10 (절기 간격 약 30일 ÷ 3)', Math.abs(m.daeunInfo.startAge + f.daeunInfo.startAge - 10) <= 1, true);

console.log('\n[7] 시간 모름 · 절입일');
const nt = calc({ year: 2026, month: 2, day: 4, hour: '' });
eq('시간 모름 → 시주 없음', nt.pillars.hour, null);
eq('절입일 + 시간 모름 → 경고 2개 (절입일, 시간 모름)', nt.warnings.length, 2);

console.log('\n[8] 분석 결과 형식');
const a = calc({ year: 1990, month: 1, day: 1, hour: 'o', name: '테스트' }).analysis;
eq('점수 50~100 범위', a.score.display >= 50 && a.score.display <= 100, true);
eq('등급 S/A/B/C/D', /^[SABCD]$/.test(a.grade.code), true);
eq('주 유형 존재', !!a.types.main.name, true);
eq('대운 9개', calc({ year: 1990, month: 1, day: 1, hour: 'o' }).daeun.length, 9);

// 다양한 사주에서 오류 없이 계산되는지 (1900~2050 무작위 3000건)
let crash = 0, gradeDist = {}, typeDist = {};
for (let i = 0; i < 3000; i++) {
  const y = 1900 + Math.floor(Math.random() * 150), mo = 1 + Math.floor(Math.random() * 12), d = 1 + Math.floor(Math.random() * 28);
  const hs = Object.keys(S.HOUR_CODES).concat(['']);
  try {
    const r = calc({ year: y, month: mo, day: d, hour: hs[Math.floor(Math.random() * hs.length)], gender: Math.random() < .5 ? 'M' : 'F' });
    gradeDist[r.analysis.grade.code] = (gradeDist[r.analysis.grade.code] || 0) + 1;
    typeDist[r.analysis.types.main.name] = (typeDist[r.analysis.types.main.name] || 0) + 1;
  } catch (e) { crash++; if (crash < 3) console.log(e); }
}
eq('무작위 3000건 계산 중 오류 0건', crash, 0);
console.log('\n  참고) 재물 그릇 분포:', JSON.stringify(gradeDist));
console.log('  참고) 돈 버는 유형 분포:', JSON.stringify(typeDist));

console.log(`\n결과: ${pass}개 통과, ${fail}개 실패\n`);
process.exit(fail ? 1 : 0);
