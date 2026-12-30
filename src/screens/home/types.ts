export interface NavItem {
  title: string;
  desc: string;
  route: string;
  params?: any;
  icon: string;
  badge?: number | boolean;
}

export interface LiveCardItem {
  liveId: string;
  title: string;
  nickname: string;
  cover: string;

  userId: string;
}
