ALTER TABLE bookings ADD COLUMN sold_by_cashier_id integer NULL REFERENCES users (id);

ALTER TABLE bookings DROP CONSTRAINT booking_has_owner;
ALTER TABLE bookings ADD CONSTRAINT booking_has_owner
  CHECK (user_id IS NOT NULL OR guest_email IS NOT NULL OR sold_by_cashier_id IS NOT NULL);
