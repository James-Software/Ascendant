alter table public.agents alter column name set default 'Ascendence';

update public.agents set name = 'Ascendence' where name = 'Ascendant';
