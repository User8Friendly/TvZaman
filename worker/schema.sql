
CREATE TABLE IF NOT EXISTS mail (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  from_addr TEXT,
  to_addr TEXT,
  subject TEXT,
  raw TEXT
);
