# 크로서블스 사내 ERP (v1)

이카운트 ERP를 대체하는 직원 공유용 웹 ERP. React + Vite + TypeScript, 백엔드는 Supabase(프로젝트 `crossables-erp`, 서울 리전).

## 기능
- 로그인(아이디/비밀번호, 관리자가 직원 계정 생성) · 사용자관리 · 내 정보(비밀번호 변경)
- 판매입력(이카운트 화면 기준): 일자-No.(일자별 자동번호), 거래처 검색, 담당자, 결제방식, 거래유형(부가세율 적용/면세/영세율), 적요, 증빙여부, 거래처 담당자, 발송일, 배송방법, 결제여부
  - 품목 그리드: 품목코드 Enter 조회, F2 찾기, 단가 ↔ 단가(vat포함) 양방향 자동계산, 공급가액/합계 직접 입력 시 역산, 합계행, 행 추가/삽입/삭제
  - 툴바: 찾기, 거래내역보기(거래처 과거 품목 불러오기), 재고불러오기, 이익계산 · 저장(F8) / 다시 작성 / 리스트 / 삭제
- 재고: 품목의 "재고관리" 체크 시 판매 저장 → 자동 차감, 전표 수정/삭제 → 자동 반영. 입고입력(구매/수입), 재고조정(실사), 재고현황, 재고수불부, 안전재고 부족 경고
- 판매조회: 기간·거래처·거래처 담당자·담당자·품목·결제여부·결제방식·적요 검색, 품목별/전표별 보기, 엑셀(xlsx)/CSV
- 미결제·후불결제 관리: 거래처별 미수금, 경과일, 일괄 결제완료 처리
- 매출집계: 월별/거래처별/품목별/담당자별 + 대시보드
- 품목/거래처(+거래처 담당자)/담당자 기초등록, 감사필드(created_by/updated_by/updated_at)

## 구조
- `src/` 프론트엔드 (HashRouter — GitHub Pages 정적 호스팅)
- `supabase/migrations/` DB 스키마·RLS·RPC(`save_sale`, `save_purchase`, `sales_summary`)·예시 데이터
- `supabase/functions/admin-users/` 직원 계정 생성/권한/비밀번호 재설정 Edge Function (관리자만)

## 보안
- 모든 테이블 RLS: 활성화된 직원 프로필(`profiles.active`)이 있는 로그인 사용자만 읽기/쓰기. anon 권한 없음.
- 브라우저에는 publishable 키만 포함 (공개되어도 RLS로 보호). service/secret 키는 Edge Function 안에서만 사용.

## 개발 / 배포
```bash
npm ci
npm run dev        # http://localhost:5173
npm run build      # dist/ 생성 → gh-pages 브랜치에 업로드하면 배포
```
