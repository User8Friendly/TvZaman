CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  clip TEXT NOT NULL,
  reason TEXT NOT NULL,
  where_on TEXT,
  title TEXT,
  uploader TEXT,
  note TEXT,
  email TEXT
);

CREATE TABLE IF NOT EXISTS mail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  from_addr TEXT,
  to_addr TEXT,
  subject TEXT,
  raw TEXT
);
