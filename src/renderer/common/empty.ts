import type { UiState } from '../../shared/ipc';
import type { AccountFeed } from '../../shared/types';

const FEED_TEXT: Record<AccountFeed, { name: string; empty: string }> = {
  following: { name: '팔로잉', empty: '지금 방송 중인 팔로잉 채널이 없습니다.' },
  subscribed: { name: '구독', empty: '구독 중인 채널이 없습니다.' },
};

export function emptyMessage(state: UiState): string {
  const { scope } = state;
  switch (scope.kind) {
    case 'recent':
      return '채널 ID 또는 라이브 주소를 입력해 방송을 추가해 주세요.';
    case 'groups':
      return '그룹에 방송을 추가해주세요.';
    case 'following':
    case 'subscribed': {
      const text = FEED_TEXT[scope.kind];
      if (!state.loggedIn) return '로그인이 필요한 그룹입니다.';
      switch (state.feedStatus[scope.kind]) {
        case 'error':
          return `${text.name} 목록을 불러오지 못했습니다.`;
        case 'ready':
          return text.empty;
        default:
          return `${text.name} 목록을 불러오는 중…`;
      }
    }
  }
}
