/** 导航条只需知道每条轮次的标识与视口顶边坐标，不依赖 DOM 类型。 */
export interface TurnPosition {
  id: string;
  top: number;
}

export interface ActiveTurnInput {
  /** 阅读线在视口中的坐标；顶边越过它的那条轮次才算“已读到”。 */
  readingLine: number;
  /**
   * 是否已滚动到底部。
   * 必须由调用方结合“内容是否可滚动”判断：内容不溢出时滚到底毫无意义，
   * 此时应停在第一条，而不是把最后一条标成当前。
   */
  scrolledToBottom: boolean;
}

/**
 * 解析当前正在阅读的轮次。
 *
 * 纯按阅读线判断会漏掉末尾：短消息的顶边永远越不过阅读线（内容就那么多），
 * 循环提前结束，高亮会停在倒数第二、三条。所以“已滚到底”必须作为独立条件
 * 覆盖为最后一条，而不是指望末尾轮次自己跨过阅读线。
 */
export function activeTurnId(
  turns: readonly TurnPosition[],
  { readingLine, scrolledToBottom }: ActiveTurnInput,
): string {
  if (!turns.length) return "";
  if (scrolledToBottom) return turns[turns.length - 1].id;
  let current = turns[0];
  for (const turn of turns) {
    if (turn.top > readingLine) break;
    current = turn;
  }
  return current.id;
}

/**
 * 判定滚动容器是否真的在底部。
 *
 * 用 1px 容差吸收亚像素布局误差；同时要求内容确实溢出，
 * 否则“不可滚动”会被误判成“已在底部”。
 */
export function isScrolledToBottom(
  { scrollTop, clientHeight, scrollHeight }: ScrollMetrics,
  tolerance = 1,
): boolean {
  if (scrollHeight <= clientHeight + tolerance) return false;
  return scrollTop + clientHeight >= scrollHeight - tolerance;
}

export interface ScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}
