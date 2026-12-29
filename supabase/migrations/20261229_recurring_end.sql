-- Düzenli alacağın bitiş tarihi (ör. kira yardımı). Boşsa süresiz.
alter table debt_records add column if not exists end_date date;
