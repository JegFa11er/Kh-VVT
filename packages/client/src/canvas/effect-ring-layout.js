/**
 * Вычисляет неперекрывающиеся позиции иконок состояний вокруг токена.
 * Старт: левый верхний угол (-135 deg / -3*PI/4), обход по часовой стрелке.
 * При заполнении первого кольца последующие кольца расширяются НАРУЖУ от токена.
 *
 * @param {object} params
 * @param {number} params.count - количество активных иконок
 * @param {number} params.tokenRadius - радиус токена в пикселях (например, gridSize * 0.42)
 * @param {number} [params.iconSize=20] - диаметр/размер иконки в пикселях
 * @param {number} [params.gap=3] - минимальный зазор между иконками в пикселях
 * @returns {Array<{ x: number, y: number, ring: number, radius: number, angle: number }>}
 */
export function computeEffectRingPositions({
  count,
  tokenRadius,
  iconSize = 20,
  gap = 3
}) {
  const total = Math.max(0, Math.floor(Number(count) || 0));
  if (total === 0) return [];

  const safeTokenRadius = Math.max(16, Number(tokenRadius) || 42);
  const safeIconSize = Math.max(12, Number(iconSize) || 20);
  const step = safeIconSize + Math.max(1, Number(gap) || 3);

  // Первое кольцо проходит по внешнему краю токена
  const baseRadius = safeTokenRadius + safeIconSize * 0.25;
  // Старт строго с левого верхнего угла (-135 градусов)
  const startAngle = (-3 * Math.PI) / 4;

  const positions = [];
  let placed = 0;
  let ring = 0;

  while (placed < total) {
    const ringRadius = baseRadius + ring * step;
    const circumference = 2 * Math.PI * ringRadius;
    const capacity = Math.max(6, Math.floor(circumference / step));
    const itemsInRing = Math.min(capacity, total - placed);
    const angleStep = (2 * Math.PI) / capacity;

    for (let i = 0; i < itemsInRing; i += 1) {
      const angle = startAngle + i * angleStep;
      positions.push({
        x: Math.cos(angle) * ringRadius,
        y: Math.sin(angle) * ringRadius,
        ring,
        radius: ringRadius,
        angle
      });
      placed += 1;
    }

    ring += 1;
  }

  return positions;
}
