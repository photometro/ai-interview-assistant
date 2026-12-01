export type UserProfile = {
  name: string;
  avatar: string;
};

export const DEFAULT_PROFILE: UserProfile = {
  name: '学习者',
  avatar: '/images/profile-avatar.svg',
};
