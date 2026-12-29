-- Düzenli alacağın runway/projeksiyon hesabına girip girmeyeceği.
-- false: tahsilatı belirsiz (ör. Mimosso maaşı) — birikmiş ay yine izlenir,
-- ama gelecek aylarda gelir olarak sayılmaz.
alter table debt_records add column if not exists in_forecast boolean not null default true;
