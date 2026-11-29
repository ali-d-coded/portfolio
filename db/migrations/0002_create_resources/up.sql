create table resources (
  id text primary key not null,
  position integer not null default 0,
  data text not null
);
