export function canAccessAdminRoute(session, profile) {
  const userId = session?.user?.id;
  return Boolean(
    userId &&
    profile?.id === userId &&
    ['owner', 'staff'].includes(profile.role),
  );
}
