import React from 'react';
import { reveal, type MathDiagram } from '../lib/mathVisual';

const COLORS = ['#bfdbfe', '#fde68a', '#bbf7d0', '#fbcfe8', '#ddd6fe', '#fed7aa', '#a5f3fc'];
const INK = '#0f172a';
const NOW = '#c2410c';
const W = 360;

const textWidth = (s: string, size: number) =>
  [...s].reduce((n, c) => n + (/[\u2e80-\u9fff\uff00-\uffef★■▲●]/.test(c) ? size : size * 0.58), 0);

/** 一段会自动缩小、必要时折成两行的字；正在求的问号用橙色 */
const Label: React.FC<{ x: number; y: number; raw: string; done: number; max?: number; size?: number; anchor?: 'middle' | 'start' | 'end' }> = ({
  x, y, raw, done, max = W, size = 15, anchor = 'middle',
}) => {
  const { text, now } = reveal(raw, done);
  if (!text) return null;
  const words = text.split(' ');
  const two = textWidth(text, 11) > max && words.length > 1;
  const cut = Math.ceil(words.length / 2);
  const lines = two ? [words.slice(0, cut).join(' '), words.slice(cut).join(' ')] : [text];
  const widest = Math.max(...lines.map((l) => textWidth(l, 1)));
  const fs = Math.max(8.5, Math.min(size, max / Math.max(widest, 0.1)));
  // 靠边的字往里挪，不出图
  const half = (widest * fs) / 2 + 3;
  const cx = anchor === 'middle' ? Math.min(Math.max(x, half), Math.max(W - half, half)) : x;
  return (
    <text textAnchor={anchor} fontSize={fs} fontWeight={now ? 900 : 700} fill={now ? NOW : INK}>
      {lines.map((l, i) => (
        <tspan key={i} x={cx} y={y + fs * 0.35 + (i - (lines.length - 1) / 2) * fs * 1.1}>{l}</tspan>
      ))}
    </text>
  );
};

const Svg: React.FC<{ h: number; w?: number; max?: number; children: React.ReactNode }> = ({ h, w = W, max = 460, children }) => (
  <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', maxWidth: max, height: 'auto', display: 'block', margin: '0 auto' }}>{children}</svg>
);

const Bar: React.FC<{ d: Extract<MathDiagram, { k: 'bar' }>; done: number }> = ({ d, done }) => {
  const full = Math.max(...d.rows.map((r) => r.s.reduce((n, s) => n + s[0], 0)));
  const room = W - 16;
  let y = 4;
  const out: React.ReactNode[] = [];
  d.rows.forEach((r, ri) => {
    const sum = r.s.reduce((n, s) => n + s[0], 0);
    const width = room * (sum / full);
    // 太短的段给最小宽度，其余按比例缩
    const min = Math.min(30, width / r.s.length);
    const raw = r.s.map((s) => Math.max(min, (s[0] / sum) * width));
    const extra = raw.reduce((a, b) => a + b, 0) - width;
    const big = raw.reduce((a, b) => a + (b > min ? b - min : 0), 0);
    const ws = raw.map((w) => (w > min && big > 0 ? w - (extra * (w - min)) / big : w));
    out.push(<Label key={`l${ri}`} x={8} y={y + 9} raw={r.l} done={done} size={14} anchor="start" />);
    let x = 8;
    const top = y + 20;
    r.s.forEach(([, t], si) => {
      const ghost = t.startsWith('~');
      const label = ghost ? t.slice(1) : t;
      const { now } = reveal(label, done);
      out.push(
        <g key={`${ri}-${si}`}>
          <rect x={x} y={top} width={ws[si]} height={36} fill={ghost ? '#fff' : COLORS[si % COLORS.length]}
            stroke={now ? NOW : '#475569'} strokeWidth={now ? 2.5 : 1.2} strokeDasharray={ghost ? '5 4' : undefined} />
          <Label x={x + ws[si] / 2} y={top + 18} raw={label} done={done} max={ws[si] - 4} />
        </g>
      );
      x += ws[si];
    });
    y = top + 36;
    if (r.t) {
      const end = 8 + width;
      out.push(<path key={`b${ri}`} d={`M8,${y + 4} v6 H${end} v-6`} fill="none" stroke="#64748b" strokeWidth={1.4} />);
      out.push(<Label key={`t${ri}`} x={Math.max(8 + width / 2, 60)} y={y + 21} raw={r.t} done={done} />);
      y += 32;
    }
    y += 10;
  });
  return <Svg h={y}>{out}</Svg>;
};

const Line: React.FC<{ d: Extract<MathDiagram, { k: 'line' }>; done: number }> = ({ d, done }) => {
  const lo = d.p[0][0];
  const hi = d.p[d.p.length - 1][0];
  const pad = 34;
  const X = (v: number) => pad + ((v - lo) / (hi - lo || 1)) * (W - pad * 2);
  // 挤在一起的点，文字错成上下两行
  let last = -99;
  let low = false;
  const lows = d.p.map(([v, t]) => {
    const half = textWidth(reveal(t, 9).text, 13) / 2;
    low = X(v) - half < last + 4 ? !low : false;
    last = X(v) + half;
    return low;
  });
  const y = d.j.length ? 56 : 18;
  const h = y + (lows.some(Boolean) ? 52 : 34);
  return (
    <Svg h={h}>
      <line x1={12} x2={W - 12} y1={y} y2={y} stroke="#334155" strokeWidth={2} />
      {d.j.map(([a, b, t], i) => {
        const x1 = X(d.p[a][0]);
        const x2 = X(d.p[b][0]);
        const { now } = reveal(t, done);
        const way = x2 < x1 ? -1 : 1; // 往回跳时箭头朝左
        return (
          <g key={i}>
            <path d={`M${x1},${y - 4} Q${(x1 + x2) / 2},${y - 48} ${x2},${y - 4}`} fill="none" stroke={now ? NOW : '#2563eb'} strokeWidth={2} />
            <path d={`M${x2 - 5 * way},${y - 11} L${x2},${y - 3} L${x2 + 3 * way},${y - 12}`} fill="none" stroke={now ? NOW : '#2563eb'} strokeWidth={2} />
            <Label x={(x1 + x2) / 2} y={y - 36} raw={t} done={done} size={13} max={Math.max(Math.abs(x2 - x1) + 14, 24)} />
          </g>
        );
      })}
      {d.p.map(([v, t], i) => (
        <g key={i}>
          <circle cx={X(v)} cy={y} r={4} fill={reveal(t, done).now ? NOW : '#334155'} />
          <Label x={X(v)} y={y + (lows[i] ? 38 : 19)} raw={t} done={done} size={13} max={110} />
        </g>
      ))}
    </Svg>
  );
};

const Flow: React.FC<{ d: Extract<MathDiagram, { k: 'flow' }>; done: number }> = ({ d, done }) => {
  const n = d.b.length;
  const bw = 58;
  const gap = (W - 16 - n * bw) / (n - 1);
  const X = (i: number) => 8 + i * (bw + gap);
  const back = d.r.some(Boolean);
  const y = 46;
  return (
    <Svg h={back ? 128 : 92}>
      {d.b.map((t, i) => {
        const { now } = reveal(t, done);
        return (
          <g key={i}>
            <rect x={X(i)} y={y} width={bw} height={36} rx={9} fill={now ? '#ffedd5' : '#dbeafe'} stroke={now ? NOW : '#1d4ed8'} strokeWidth={now ? 2.5 : 1.5} />
            <Label x={X(i) + bw / 2} y={y + 18} raw={t} done={done} size={17} max={bw - 6} />
          </g>
        );
      })}
      {d.f.map((t, i) => {
        const a = X(i) + bw / 2;
        const b = X(i + 1) + bw / 2;
        return (
          <g key={`f${i}`}>
            <path d={`M${a + 6},${y - 3} Q${(a + b) / 2},${y - 26} ${b - 6},${y - 3}`} fill="none" stroke="#2563eb" strokeWidth={2} />
            <path d={`M${b - 15},${y - 9} L${b - 6},${y - 3} L${b - 9},${y - 13}`} fill="none" stroke="#2563eb" strokeWidth={2} />
            <Label x={(a + b) / 2} y={y - 30} raw={t} done={done} size={14} max={b - a + 10} />
          </g>
        );
      })}
      {back && d.r.map((t, i) => {
        const a = X(i) + bw / 2;
        const b = X(i + 1) + bw / 2;
        const yy = y + 39;
        return (
          <g key={`r${i}`}>
            <path d={`M${b - 6},${yy} Q${(a + b) / 2},${yy + 23} ${a + 6},${yy}`} fill="none" stroke={NOW} strokeWidth={2} strokeDasharray="5 3" />
            <path d={`M${a + 15},${yy + 6} L${a + 6},${yy} L${a + 9},${yy + 10}`} fill="none" stroke={NOW} strokeWidth={2} />
            <Label x={(a + b) / 2} y={yy + 27} raw={t} done={done} size={14} max={b - a} />
          </g>
        );
      })}
    </Svg>
  );
};

const Rect: React.FC<{ d: Extract<MathDiagram, { k: 'rect' }>; done: number }> = ({ d, done }) => {
  const u = Math.min(230 / d.w, 150 / d.h);
  const w = d.w * u;
  const h = d.h * u;
  const x = (W - w) / 2 + 10;
  const y = 30;
  const cols = d.cols || 0;
  const g = d.gap ? d.gap[0] * u : 0;
  return (
    <Svg h={y + h + (d.gap ? 34 : 14)}>
      <rect x={x} y={y} width={w} height={h} fill="#dbeafe" stroke="none" />
      {Array.from({ length: d.fill || 0 }, (_, i) => (
        <rect key={i} x={x + w - ((i + 1) * w) / cols} y={y} width={w / cols} height={h} fill="#fecaca" />
      ))}
      {cols > 1 && Array.from({ length: cols - 1 }, (_, i) => (
        <line key={i} x1={x + ((i + 1) * w) / cols} x2={x + ((i + 1) * w) / cols} y1={y} y2={y + h} stroke="#1d4ed8" strokeDasharray="5 4" strokeWidth={1.4} />
      ))}
      <path d={g ? `M${x + (w - g) / 2},${y + h} H${x} V${y} H${x + w} V${y + h} H${x + (w + g) / 2}` : `M${x},${y} H${x + w} V${y + h} H${x} Z`}
        fill="none" stroke="#1d4ed8" strokeWidth={3} />
      {d.diag && <path d={`M${x},${y} L${x + w},${y + h} M${x + w},${y} L${x},${y + h}`} stroke="#1d4ed8" strokeWidth={2} strokeDasharray={d.axes ? '6 4' : undefined} />}
      {d.axes && <path d={`M${x + w / 2},${y - 6} V${y + h + 6} M${x - 6},${y + h / 2} H${x + w + 6}`} stroke="#c2410c" strokeWidth={2} strokeDasharray="6 4" />}
      {d.solid && (
        <path d={`M${x + 34},${y + 24} H${x + w - 34} V${y + h - 24} H${x + 34} Z M${x},${y} l34,24 M${x + w},${y} l-34,24 M${x},${y + h} l34,-24 M${x + w},${y + h} l-34,-24`}
          fill="none" stroke="#c2410c" strokeWidth={2} />
      )}
      {d.wall && <line x1={x - 8} x2={x + w + 8} y1={y} y2={y} stroke="#78350f" strokeWidth={8} />}
      <Label x={x + w / 2} y={14} raw={d.top} done={done} />
      <Label x={x - 8} y={y + h / 2} raw={d.left} done={done} anchor="end" max={x - 12} />
      <Label x={x + w / 2} y={y + h / 2} raw={d.mid} done={done} max={w - 8} />
      {d.gap && <Label x={x + w / 2} y={y + h + 16} raw={d.gap[1]} done={done} />}
      {d.inner && (
        <>
          <rect x={x + d.inner[0] * u} y={y + d.inner[1] * u} width={d.inner[2] * u} height={d.inner[3] * u} fill="#fde68a" stroke="#b45309" strokeWidth={2} />
          <Label x={x + (d.inner[0] + d.inner[2] / 2) * u} y={y + (d.inner[1] + d.inner[3] / 2) * u} raw={d.inner[4]} done={done} />
        </>
      )}
    </Svg>
  );
};

const Grid: React.FC<{ d: Extract<MathDiagram, { k: 'grid' }> }> = ({ d }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, justifyContent: 'center' }}>
    {d.g.map((g, gi) => {
      const c = Math.min(34, (d.g.length > 1 ? 150 : 330) / g.c);
      const fill = new Set(g.f);
      return (
        <div key={gi} style={{ textAlign: 'center' }}>
          <svg viewBox={`0 0 ${g.c * c + 2} ${g.r * c + 2}`} style={{ width: g.c * c + 2, maxWidth: '100%', height: 'auto' }}>
            {Array.from({ length: g.c * g.r }, (_, i) => (
              <rect key={i} x={1 + (i % g.c) * c} y={1 + Math.floor(i / g.c) * c} width={c} height={c} fill={fill.has(i) ? '#fcd34d' : '#fff'} stroke="#475569" strokeWidth={1.3} />
            ))}
          </svg>
          {g.t && <div style={{ fontSize: 13.5, fontWeight: 700, color: '#334155' }}>{g.t}</div>}
        </div>
      );
    })}
  </div>
);

const Coord: React.FC<{ d: Extract<MathDiagram, { k: 'coord' }>; done: number }> = ({ d, done }) => {
  const u = 30;
  const n = 8;
  const m = 6;
  const X = (v: number) => 60 + v * u;
  const Y = (v: number) => 12 + (m - v) * u;
  const [a, b, c] = d.p;
  return (
    <Svg h={m * u + 40}>
      {Array.from({ length: n + 1 }, (_, i) => <line key={`v${i}`} x1={X(i)} x2={X(i)} y1={Y(0)} y2={Y(m)} stroke="#cbd5e1" />)}
      {Array.from({ length: m + 1 }, (_, i) => <line key={`h${i}`} x1={X(0)} x2={X(n)} y1={Y(i)} y2={Y(i)} stroke="#cbd5e1" />)}
      <path d={`M${X(0)},${Y(m)} V${Y(0)} H${X(n)}`} fill="none" stroke="#334155" strokeWidth={2} />
      {Array.from({ length: n + 1 }, (_, i) => <Label key={`x${i}`} x={X(i)} y={Y(0) + 13} raw={String(i)} done={9} size={12} />)}
      {Array.from({ length: m }, (_, i) => <Label key={`y${i}`} x={X(0) - 12} y={Y(i + 1)} raw={String(i + 1)} done={9} size={12} />)}
      <path d={`M${X(a[0])},${Y(a[1])} H${X(b[0])}`} stroke={done === 0 ? NOW : '#2563eb'} strokeWidth={3} />
      {done >= 1 && <path d={`M${X(b[0])},${Y(b[1])} V${Y(c[1])}`} stroke={done === 1 ? NOW : '#2563eb'} strokeWidth={3} />}
      <circle cx={X(a[0])} cy={Y(a[1])} r={6} fill="#2563eb" />
      {done >= 2 && <circle cx={X(c[0])} cy={Y(c[1])} r={6} fill="#15803d" />}
      <Label x={X(a[0]) - 4} y={Y(a[1]) + 16} raw={d.t[0]} done={done} size={13} />
      <Label x={(X(a[0]) + X(b[0])) / 2} y={Y(a[1]) - 12} raw={d.t[1]} done={done} size={13} />
      <Label x={X(b[0]) + 24} y={(Y(b[1]) + Y(c[1])) / 2} raw={d.t[2]} done={done} size={13} />
      <Label x={X(c[0])} y={Y(c[1]) - 15} raw={d.t[3]} done={done} size={14} />
    </Svg>
  );
};

const Table: React.FC<{ d: Extract<MathDiagram, { k: 'table' }>; done: number }> = ({ d, done }) => {
  // 列多时字和边距收小；短词不折行，免得手机上变成竖排
  const n = d.rows[0].length;
  const size = n > 5 ? 13 : n > 3 ? 14 : 15.5;
  const pad = n > 5 ? '6px 3px' : n > 3 ? '7px 5px' : '7px 9px';
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', margin: '0 auto', fontSize: size, fontWeight: 700, color: INK }}>
        <tbody>
          {d.rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((cell, ci) => {
                const { text, now } = reveal(cell, done);
                return (
                  <td key={ci} style={{
                    border: '1.5px solid #94a3b8', padding: pad, textAlign: 'center', minWidth: d.rows[0][ci] === ',' ? 6 : n > 5 ? 18 : 24,
                    whiteSpace: text.length <= 6 ? 'nowrap' : 'normal',
                    background: now ? '#ffedd5' : ri === 0 ? '#dbeafe' : '#fff', color: now ? NOW : INK, fontWeight: now ? 900 : 700,
                  }}>{text}</td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const Draw: React.FC<{ d: Extract<MathDiagram, { k: 'draw' }>; done: number }> = ({ d, done }) => (
  <Svg h={d.h}>
    {d.e.filter((e) => done >= (e.n || 0)).map((e, i) => {
      const look = { fill: e.f || 'none', stroke: e.c || '#1d4ed8', strokeWidth: 2.2, strokeDasharray: e.d ? '6 4' : undefined };
      if (e.t === 'l') return <line key={i} x1={e.a[0]} y1={e.a[1]} x2={e.a[2]} y2={e.a[3]} {...look} />;
      if (e.t === 'c') return <circle key={i} cx={e.a[0]} cy={e.a[1]} r={e.a[2]} {...look} />;
      if (e.t === 'p') return <polygon key={i} points={e.a.join(' ')} {...look} />;
      return <Label key={i} x={e.a[0]} y={e.a[1]} raw={e.s || ''} done={done} />;
    })}
  </Svg>
);

/** done = 已经填对了几步；还没填到的数在图里是问号 */
export const MathDiagramView: React.FC<{ d: MathDiagram; done: number; ownSvg?: string }> = ({ d, done, ownSvg }) => {
  switch (d.k) {
    case 'bar': return <Bar d={d} done={done} />;
    case 'line': return <Line d={d} done={done} />;
    case 'flow': return <Flow d={d} done={done} />;
    case 'rect': return <Rect d={d} done={done} />;
    case 'grid': return <Grid d={d} />;
    case 'table': return <Table d={d} done={done} />;
    case 'coord': return <Coord d={d} done={done} />;
    case 'draw': return <Draw d={d} done={done} />;
    case 'own': return ownSvg ? <div dangerouslySetInnerHTML={{ __html: ownSvg }} /> : null;
  }
};
