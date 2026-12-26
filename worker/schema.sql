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
