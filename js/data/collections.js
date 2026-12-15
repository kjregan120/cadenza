// 专辑(曲包)。unlockStars = 解锁所需的累计星星数;theme 决定该专辑歌曲的游戏内配色(deco = 背景里漂浮的小图案)。

export const COLLECTIONS = [
  { id: 'beginnings',      icon: '🌱', name: { zh: '启程', en: 'Beginnings' },                unlockStars: 0,  theme: { bg: ['#c9f7d4', '#fff6b8'], accent: '#22b45a', deco: ['🌱', '🦋', '🌼'] } },
  { id: 'chinese',         icon: '🏮', name: { zh: '中国旋律', en: 'Chinese Melodies' },       unlockStars: 0,  theme: { bg: ['#ffd3c9', '#fff0c2'], accent: '#f0503c', deco: ['🏮', '🐼', '🎋'] } },
  { id: 'classical-vienna',icon: '🎻', name: { zh: '维也纳古典', en: 'Classical Vienna' },     unlockStars: 2,  theme: { bg: ['#fff0a8', '#ffd9ec'], accent: '#e08a00', deco: ['🎻', '🍰', '🎀'] } },
  { id: 'baroque',         icon: '⛪', name: { zh: '巴洛克', en: 'Baroque' },                  unlockStars: 6,  theme: { bg: ['#bfe3ff', '#e9dcff'], accent: '#3b82f6', deco: ['🏰', '🕊️', '☁️'] } },
  { id: 'romantic',        icon: '🌹', name: { zh: '浪漫主义', en: 'Romantic Era' },           unlockStars: 10, theme: { bg: ['#ffc9e3', '#ffe9cf'], accent: '#ec4899', deco: ['🌹', '💖', '🍓'] } },
  { id: 'ballet-opera',    icon: '🩰', name: { zh: '芭蕾与歌剧', en: 'Ballet & Opera' },       unlockStars: 15, theme: { bg: ['#e6ccff', '#ffd6ea'], accent: '#a855f7', deco: ['🩰', '🦢', '🎀'] } },
  { id: 'waltz',           icon: '💫', name: { zh: '圆舞曲之夜', en: 'Waltz Night' },          unlockStars: 20, theme: { bg: ['#b5f0ff', '#d9d6ff'], accent: '#0ea5c6', deco: ['💫', '🫧', '🌙'] } },
  { id: 'march',           icon: '🥁', name: { zh: '进行曲', en: 'Marches' },                  unlockStars: 26, theme: { bg: ['#ffe0b3', '#c9ecff'], accent: '#f57c1f', deco: ['🥁', '🎈', '🎺'] } },
  { id: 'east-asia',       icon: '🌸', name: { zh: '东方之韵', en: 'Eastern Echoes' },         unlockStars: 32, theme: { bg: ['#ffd0dc', '#e0f5d8'], accent: '#f2557f', deco: ['🌸', '🐠', '🍡'] } },
  { id: 'celtic',          icon: '🍀', name: { zh: '凯尔特与不列颠', en: 'Celtic & British Isles' }, unlockStars: 38, theme: { bg: ['#bff5d6', '#d3f0ff'], accent: '#10a56e', deco: ['🍀', '🌈', '🐑'] } },
  { id: 'americana',       icon: '🤠', name: { zh: '美洲民谣', en: 'Americana' },              unlockStars: 45, theme: { bg: ['#ffe7a3', '#bde8ff'], accent: '#e8890c', deco: ['🤠', '🐴', '🌻'] } },
  { id: 'world',           icon: '🌍', name: { zh: '世界之声', en: 'Around the World' },       unlockStars: 52, theme: { bg: ['#b8f5ea', '#fff0bd'], accent: '#0fa394', deco: ['🌍', '🐢', '🐘'] } },
  { id: 'christmas',       icon: '🎄', name: { zh: '圣诞颂歌', en: 'Christmas Carols' },       unlockStars: 60, theme: { bg: ['#d2e4ff', '#ffd9dd'], accent: '#5b6ef0', deco: ['🎄', '⛄', '🎁'] } },
  { id: 'virtuoso',        icon: '🔥', name: { zh: '炫技巅峰', en: 'Virtuoso' },               unlockStars: 70, theme: { bg: ['#ffcfb8', '#fff09e'], accent: '#f43f4e', deco: ['🔥', '🚀', '🌟'] } },
];

export function collectionById(id) {
  return COLLECTIONS.find((c) => c.id === id);
}
