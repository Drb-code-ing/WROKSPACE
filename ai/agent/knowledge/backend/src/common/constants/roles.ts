export const RoleCode = {
  Admin: 'ROLE_ADMIN',
  REVIEWER: 'ROLE_REVIEWER',
  USER: 'ROLE_USER',
} as const;

// 取出RoleCode中所有key，再取对应的value组成联合类型
// 'ROLE_ADMIN' | 'ROLE_REVIEWER' | 'ROLE_USER'
export type RoleCodeValue = (typeof RoleCode)[keyof typeof RoleCode];
