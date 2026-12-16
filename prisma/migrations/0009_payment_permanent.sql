-- Money records are permanent outside the demo.
-- Even a raw SQL DELETE of a Payment, its Invoice, or its Project (via ON DELETE CASCADE)
-- is rejected by SQLite unless Meta.environment = 'demo'.
CREATE TRIGGER "Payment_no_delete_outside_demo"
BEFORE DELETE ON "Payment"
WHEN (SELECT "value" FROM "Meta" WHERE "key" = 'environment') IS NOT 'demo'
BEGIN
  SELECT RAISE(ABORT, 'Payment rows are permanent outside the demo');
END;

CREATE TRIGGER "Payment_no_update_outside_demo"
BEFORE UPDATE ON "Payment"
WHEN (SELECT "value" FROM "Meta" WHERE "key" = 'environment') IS NOT 'demo'
BEGIN
  SELECT RAISE(ABORT, 'Payment rows are immutable outside the demo');
END;
