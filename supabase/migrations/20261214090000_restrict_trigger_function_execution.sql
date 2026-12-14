-- Trigger-only SECURITY DEFINER functions must not be callable as RPC endpoints.
revoke all on function core.activate_confirmed_group_memberships() from public, anon, authenticated;
revoke all on function hr.sync_org_staffing_norm_on_value_rename() from public, anon, authenticated;
revoke all on function hr.validate_staffing_position_capacity() from public, anon, authenticated;
