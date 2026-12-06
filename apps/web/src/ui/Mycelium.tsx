/** Decorative constellation used on the boot and login surfaces. */
export function Mycelium({ size = 220 }: { size?: number }) {
  const nodes: Array<[number, number, number]> = [
    [18, 62, 1.6], [44, 44, 2.2], [64, 76, 1.4], [86, 40, 2], [104, 66, 1.5],
    [130, 32, 1.6], [150, 58, 2.1], [168, 86, 1.4], [186, 44, 1.8], [200, 72, 1.4],
    [36, 100, 1.3], [74, 110, 1.5], [116, 100, 1.6], [158, 112, 1.3], [192, 104, 1.4],
  ]
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [1, 3], [3, 4], [3, 5], [5, 6], [6, 7], [6, 8], [8, 9],
    [2, 10], [10, 11], [2, 11], [4, 12], [11, 12], [7, 13], [13, 14], [9, 14], [12, 13],
  ]
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 220 136" fill="none" aria-hidden style={{ opacity: 0.55 }}>
      <g stroke="currentColor" strokeWidth="0.6" opacity="0.35">
        {edges.map(([a, b], index) => (
          <line key={index} x1={nodes[a]![0]} y1={nodes[a]![1]} x2={nodes[b]![0]} y2={nodes[b]![1]} />
        ))}
      </g>
      {nodes.map(([x, y, r], index) => (
        <circle key={index} cx={x} cy={y} r={r} fill="var(--accent)" opacity={0.7}>
          <animate attributeName="opacity" values="0.25;0.9;0.25" dur={`${2.4 + (index % 5) * 0.4}s`} repeatCount="indefinite" />
        </circle>
      ))}
    </svg>
  )
}
