# 돈길찾기

> 사주로 찾는 나만의 돈길 — 금전운 특화 사주 웹서비스 (검토용 시안)

## 페이지

| 파일 | 내용 |
|---|---|
| `index.html` | 검토용 시안 목록 |
| `돈길찾기_메인페이지_시안.html` | 메인 페이지 · 사주 입력 |
| `돈길찾기_결과페이지_시안.html` | 무료 재물운 결과 (실제 계산) |
| `돈길찾기_프리미엄상세_시안.html` | 프리미엄 리포트 상세 · 주문 확인 |
| `돈길찾기_로고_시안.html` | 로고 시안 비교 |

## 사주 계산 엔진

- `js/saju-engine.js` — 만세력(연·월·일·시주, 대운, 세운) + 재물운 분석
- `js/lib/` — [lunar-javascript](https://github.com/6tail/lunar-javascript) (24절기), [korean-lunar-calendar](https://github.com/usingsky/korean_lunar_calendar_js) (한국천문연구원 기준 음력). 둘 다 MIT 라이선스이며, 원문은 `js/lib/LICENSES.md`에 있습니다.

### 테스트

```bash
node tests/saju-engine.test.js
```

## 로컬에서 보기

```bash
python -m http.server 8000
# → http://localhost:8000
```

---

※ 외부 오픈 전 검토용입니다. 분석 결과는 명리학 기반 참고 정보이며 투자·재무 판단의 근거가 될 수 없습니다.
