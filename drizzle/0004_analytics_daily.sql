CREATE TABLE IF NOT EXISTS analytics_daily (
  day TEXT NOT NULL,
  event_type TEXT NOT NULL,
  product_id INTEGER NOT NULL DEFAULT 0,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(day,event_type,product_id)
);
