type AdminBadgeProps = {
  className?: string;
};

export const AdminBadge = ({ className }: AdminBadgeProps) => (
  <span className={["admin-badge", className].filter(Boolean).join(" ")} title="Администратор">
    ADMIN
  </span>
);
