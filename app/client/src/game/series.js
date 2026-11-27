// Запись партии по сериям.

/** Действия, сгруппированные по сериям: [{series, color, actions: [...]}]. */
export function groupBySeries(actions) {
  const out = [];
  for (const a of actions) {
    const last = out[out.length - 1];
    if (last && last.series === a.series) last.actions.push(a);
    else out.push({ series: a.series, color: a.color, actions: [a] });
  }
  return out;
}

/** Последнее действие позиции после `ply` действий (для подсветки) или null. */
export function lastCell(actions, ply) {
  return ply > 0 && actions[ply - 1] ? actions[ply - 1].cell : null;
}
