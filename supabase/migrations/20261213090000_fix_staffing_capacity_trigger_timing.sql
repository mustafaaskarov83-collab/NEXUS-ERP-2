-- Capacity validation must run BEFORE the employment row is written.
-- The validator computes current occupancy and adds NEW.staffing_fraction itself.
-- Running it AFTER INSERT counted NEW twice.
drop trigger if exists employments_staffing_capacity_guard on hr.employments;

create trigger employments_staffing_capacity_guard
before insert or update of staffing_position_id, staffing_fraction, status
on hr.employments
for each row
execute function hr.validate_staffing_position_capacity();
