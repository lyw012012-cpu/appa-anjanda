// 화면 색·글자·간격. 색은 팀원이 그린 노란 고양이에서 뽑았다(털 #F8F0D0, 선 #4A4A4A, 볼 #F6D3D3).
// 글자색은 바탕 위 대비 4.5:1 이상으로 골랐다.
export const color = {
  bg: '#FFFBF0', // 바탕(아주 연한 크림)
  card: '#FFFFFF',
  cream: '#F8F0D0', // 노란 고양이 털
  yellow: '#F2D98B', // 주 버튼
  text: '#4A4A4A', // 고양이 선 = 본문 글자
  sub: '#6B655C', // 보조 글자
  border: '#EADFC0',
  cheek: '#F6D3D3', // 고양이 볼(주의 카드)
  danger: '#A8322A',
  night: '#2B2823', // 울림 화면 바탕
  nightLine: '#5A5348',
  nightText: '#FFF8E6',
  nightSub: '#D9CFB8',
} as const;

export const font = { small: 13, body: 16, title: 20, big: 30, huge: 64 } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;
export const radius = { s: 10, m: 16, l: 24 } as const;

export const cats = {
  sit: require('../assets/images/cats/cat-sit.png'),
  walk: require('../assets/images/cats/cat-walk.png'),
  white: require('../assets/images/cats/cat-white.png'),
};
