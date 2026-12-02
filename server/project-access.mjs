// Project queries use the alias p. Workspace managers retain access so they
// can administer restricted projects and recover their membership.
export const projectMemberSql = (userId) => `EXISTS (
    SELECT 1 FROM members m
    WHERE m.workspace_id=p.workspace_id AND m.user_id=${userId}
      AND (m.role='admin' OR p.restricted=0 OR EXISTS (
        SELECT 1 FROM project_members pm WHERE pm.project_id=p.id AND pm.user_id=m.user_id
      ))
  )`;

export const projectAccessSql = `(? OR ${projectMemberSql("?")})`;

export const projectAccessParams = (user) => [Number(!!user.admin), user.id];
