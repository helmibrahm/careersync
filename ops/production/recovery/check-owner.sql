DO $check$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.owners WHERE kind = 'local' AND user_id IS NULL) THEN
        RAISE EXCEPTION 'Missing migration-owned local identity';
    END IF;
    IF (SELECT count(*) FROM public.owners WHERE kind = 'private') <> 1 OR NOT EXISTS (
        SELECT 1 FROM public.owners o JOIN public.identity_users u ON u.id = o.user_id
        WHERE o.kind = 'private'
    ) THEN
        RAISE EXCEPTION 'Expected exactly one enrolled private owner';
    END IF;
END
$check$;
