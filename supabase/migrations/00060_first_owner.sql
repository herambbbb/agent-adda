-- The setup page makes the first owner. Once there is one, this does nothing.
CREATE FUNCTION hub_first_owner(p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Two people at once: the second waits here, then finds the first.
  LOCK TABLE admin_users IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM admin_users) THEN RETURN false; END IF;
  INSERT INTO admin_users (user_id) VALUES (p_user);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION hub_first_owner(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION hub_first_owner(uuid) TO service_role;
