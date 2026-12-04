-- 기본 담당자(이카운트 판매현황 기준) + 예시 데이터
insert into public.employees (code, name, sort) values
 ('E01','이준수',1),('E02','이예지',2),('E03','백결',3),('E04','최인희',4),('E05','김지영',5),('E06','김민경',6),('E07','이지훈',7);

insert into public.customers (code, name, biz_no, phone, default_payment, memo) values
 ('C0001','(예시) 주식회사 샘플상사','000-00-00000','02-000-0000','국민은행','예시 거래처 - 삭제/수정 가능'),
 ('C0002','(예시) 샘플고등학교',null,'031-000-0000','기업은행','예시 거래처'),
 ('C0003','(예시) 개인고객 홍길동',null,'010-0000-0000','카드결제','예시 거래처');
insert into public.customer_contacts (customer_id, name, dept, phone)
select id, '(예시) 김담당', '총무팀', '010-1111-2222' from public.customers where code='C0001';
insert into public.customer_contacts (customer_id, name, dept, phone)
select id, '(예시) 박선생', '행정실', '010-3333-4444' from public.customers where code='C0002';

insert into public.items (code, name, spec, unit, category, sale_price, purchase_price, track_stock, safety_stock, memo) values
 ('P0001','(예시) 해외) 사원증 목걸이줄','20*900mm','EA','사원증 목걸이줄',600,250,false,0,'예시 품목'),
 ('P0002','(예시) 빠른제작 LED 키캡 키링 (1구)',null,'EA','키캡 키링',3500,1500,false,0,'예시 품목'),
 ('P0003','(예시) 키캡 색상 #3',null,'EA','키캡 부자재',0,120,true,200,'예시 재고관리 품목'),
 ('P0004','(예시) 키캡 색상 #4',null,'EA','키캡 부자재',0,120,true,200,'예시 재고관리 품목'),
 ('P0005','(예시) 기성품 입장권팔찌(블루)','250*20mm','EA','입장권팔찌',50,15,true,1000,'예시 재고관리 품목'),
 ('P0006','(예시) 풀컬러 디지털밴드 [일반형]','250*19mm','EA','디지털밴드',120,40,false,0,'예시 품목'),
 ('P0007','(예시) 원단팔찌 : 전사인쇄','15*350mm','EA','승화 손목밴드',700,250,false,0,'예시 품목'),
 ('P0008','(예시) PVC 카드 키링',null,'EA','PVC 카드/키링',900,350,false,0,'예시 품목'),
 ('S0001','배송비: 로젠택배',null,'건','배송비',4000,0,false,0,null);

insert into public.stock_moves (item_id, move_type, qty, memo)
select id, '기초', q, '예시 기초재고' from public.items i
join (values ('P0003',1000),('P0004',150),('P0005',5000)) v(c,q) on v.c = i.code;
