/**
 * 往浏览器给本网站的空间（localStorage，通常约 5 MB）里存东西。
 *
 * 里面绝大部分是云端内容的副本，清掉也能重新下载；真正不能丢的是还没传上云端的进度。
 * 空间不够时，先清副本，给进度腾地方。
 */

/** 云端都有、可以随时清掉的副本，按「占地方、又不急着用」的先后排 */
const CLOUD_COPIES = ['leon_mistake_ledger', 'leon_textbook_preferences', 'leon_custom_vocab', 'leon_answer_log'];

const trySet = (key: string, value: string): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};

/** 存一项，存不下就清副本再试。返回存没存上，不抛错 */
export const setLocal = (key: string, value: string): boolean => {
  if (trySet(key, value)) return true;
  if (CLOUD_COPIES.includes(key)) {
    // 副本自己存不下就不存了；旧的那份也删掉，免得以后读到过时内容
    try {
      localStorage.removeItem(key);
    } catch {
      // 浏览器不让用这块空间，没什么可清的
    }
    return false;
  }
  for (const copy of CLOUD_COPIES) {
    try {
      if (localStorage.getItem(copy) === null) continue;
      localStorage.removeItem(copy);
    } catch {
      return false;
    }
    if (trySet(key, value)) return true;
  }
  return false;
};
